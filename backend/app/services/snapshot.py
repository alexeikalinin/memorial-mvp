"""Encrypted application backups. The web service never possesses a decryption key."""
import fcntl
import hashlib
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time
from contextlib import closing
from datetime import datetime, timezone
from urllib.parse import urlparse, unquote
from zipfile import ZipFile

BLOCK = 1024 * 1024
log = logging.getLogger(__name__)


def sha(path):
    with path.open('rb') as data:
        return hashlib.file_digest(data, 'sha256').hexdigest()


def dump_env(url):
    parsed = urlparse(url)
    if not parsed.scheme.startswith('postgres') or not parsed.hostname:
        raise ValueError('PostgreSQL required')
    return dict(PATH=os.environ['PATH'], PGHOST=parsed.hostname, PGPORT=str(parsed.port or 5432),
                PGDATABASE=unquote(parsed.path[1:]), PGUSER=unquote(parsed.username or ''),
                PGPASSWORD=unquote(parsed.password or ''), PGCONNECT_TIMEOUT='20',
                PGSSLMODE='disable' if parsed.hostname in ('localhost', '127.0.0.1') else 'require')


def build_snapshot(directory, recipient, database_url, storage, bucket, roots):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    name = datetime.now(timezone.utc).strftime('vspomin-%Y%m%d-%H%M%S-%f.zip.age')
    final = directory / name
    part = directory / (name + '.partial')
    manifest = {}

    def add(archive, path, source, expected=None):
        if path in manifest or '..' in path.split('/') or path.startswith('/') or '\\' in path:
            raise ValueError('Invalid or duplicate file path')
        digest = hashlib.sha256()
        total = 0
        with archive.open(path, 'w', force_zip64=True) as target:
            while chunk := source.read(BLOCK):
                if shutil.disk_usage(directory).free < 128 * BLOCK:
                    raise OSError('Backup volume low on free space')
                digest.update(chunk)
                total += len(chunk)
                target.write(chunk)
        if expected is not None and total != expected:
            raise IOError('Incomplete file')
        manifest[path] = digest.hexdigest()

    try:
        with part.open('xb') as output:
            with subprocess.Popen(['age', '-r', recipient], stdin=subprocess.PIPE, stdout=output,
                                  stderr=subprocess.DEVNULL) as enc:
                with enc.stdin, ZipFile(enc.stdin, 'w', allowZip64=True) as archive:
                    with subprocess.Popen(['pg_dump', '-Fc', '--no-owner', '--no-acl', '--schema=public',
                                           '--lock-wait-timeout=30000'], env=dump_env(database_url),
                                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as dump:
                        with dump.stdout:
                            add(archive, 'database.dump', dump.stdout)
                        if dump.wait():
                            raise RuntimeError('Database export failed')
                    if bucket:
                        if not storage:
                            raise RuntimeError('Missing storage credentials')
                        for page in storage.get_paginator('list_objects_v2').paginate(Bucket=bucket):
                            for item in page.get('Contents', []):
                                key = item['Key']
                                if key.endswith('/') and not item['Size']:
                                    continue
                                result = storage.get_object(Bucket=bucket, Key=key)
                                with closing(result['Body']) as stream:
                                    if result.get('ETag') != item.get('ETag'):
                                        raise IOError('Storage object changed')
                                    add(archive, 'storage/' + key, stream, item['Size'])
                    for folder, root in roots.items():
                        for path in root.rglob('*'):
                            if path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(root.resolve()):
                                if folder == 'uploads' and path.relative_to(root).parts[0] == 'voices':
                                    continue  # transient voice processing files
                                with path.open('rb') as stream:
                                    add(archive, folder + '/' + path.relative_to(root).as_posix(), stream, path.stat().st_size)
                    archive.writestr('manifest.json', json.dumps({'version': 1, 'files': manifest}))
                if enc.wait():
                    raise RuntimeError('Encryption failed')
            output.flush()
            os.fsync(output.fileno())
        digest = sha(part)
        if not part.stat().st_size or sha(part) != digest:
            raise IOError('Snapshot readback failed')
        final.with_suffix('.age.sha256').write_text(digest)
        part.rename(final)
        return final
    finally:
        part.unlink(missing_ok=True)


def valid_snapshot(path):
    check = path.with_suffix('.age.sha256')
    return path.is_file() and check.is_file() and sha(path) == check.read_text().strip()


def restore_to_empty_directory(path, identity, target):
    """No connection to a database. Unpack into a NEW local directory for review."""
    if not valid_snapshot(path):
        raise ValueError('Invalid encrypted file checksum')
    target.mkdir(mode=0o700, parents=False, exist_ok=False)
    archive_path = target / 'archive.zip'
    try:
        with archive_path.open('xb') as output:
            subprocess.run(['age', '-d', '-i', str(identity), str(path)], stdout=output, check=True)
        with ZipFile(archive_path) as archive:
            spec = json.loads(archive.read('manifest.json'))
            files = spec['files']
            if spec['version'] != 1 or 'database.dump' not in files or len(files) + 1 != len(archive.infolist()):
                raise ValueError('Incomplete snapshot')
            for name, digest in files.items():
                dest = target / name
                if not dest.resolve().is_relative_to(target.resolve()) or '..' in name.split('/'):
                    raise ValueError('Unsafe archive entry')
                dest.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(name) as source, dest.open('xb') as output:
                    shutil.copyfileobj(source, output)
                if sha(dest) != digest:
                    raise ValueError('File checksum mismatch')
        subprocess.run(['pg_restore', '--file=/dev/null', str(target / 'database.dump')], check=True)
        archive_path.unlink()
    except Exception:
        shutil.rmtree(target)
        raise


def snapshot_dir():
    mount = os.getenv('RAILWAY_VOLUME_MOUNT_PATH')
    return Path(mount) / 'snapshots' if mount and os.getenv('BACKUP_AGE_RECIPIENT') else None


def run_due():
    from app.config import settings
    from app.services.s3_service import get_s3_client
    directory = snapshot_dir()
    if not directory:
        return
    directory.mkdir(mode=0o700, exist_ok=True)
    with (directory / '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        copies = sorted(directory.glob('vspomin-*.zip.age'), reverse=True)
        if copies and time.time() - copies[0].stat().st_mtime < 86400 and valid_snapshot(copies[0]):
            return
        for abandoned in directory.glob('vspomin-*.zip.age.partial'):
            abandoned.unlink()
        if settings.USE_S3 and not settings.S3_BUCKET_NAME:
            raise RuntimeError('Missing storage bucket')
        build_snapshot(directory, os.environ['BACKUP_AGE_RECIPIENT'], settings.DATABASE_URL,
                       get_s3_client(), settings.S3_BUCKET_NAME if settings.USE_S3 else None,
                       {'uploads': Path('uploads'), 'generated_audio': directory.parent / 'generated_audio'})
        for old in copies[6:]:
            old.unlink()
            old.with_suffix('.age.sha256').unlink(missing_ok=True)
        log.info('Encrypted snapshot completed')


def start_scheduler():
    if not snapshot_dir():
        return
    def loop():
        while True:
            try:
                run_due()
            except Exception as error:
                log.error('Backup did not complete (%s)', type(error).__name__)
            time.sleep(3600)
    threading.Thread(target=loop, name='encrypted-snapshot', daemon=True).start()


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('archive', type=Path)
    parser.add_argument('identity', type=Path)
    parser.add_argument('new_directory', type=Path)
    args = parser.parse_args()
    restore_to_empty_directory(args.archive, args.identity, args.new_directory)
