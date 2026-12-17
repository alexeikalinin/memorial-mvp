"""Opt-in integration test using two new databases on a disposable local PostgreSQL."""
import io
import os
import subprocess
from uuid import uuid4

import pytest

from app.services.snapshot import build_snapshot, restore_to_empty_directory, dump_env


class Storage:
    def get_paginator(self, operation):
        return self

    def paginate(self, **kw):
        yield {'Contents': [{'Key': 'photos/test.jpg', 'Size': 5}]}

    def get_object(self, **kw):
        return {'Body': io.BytesIO(b'photo')}


@pytest.mark.skipif(not os.getenv('SNAPSHOT_QA_PORT'), reason='Requires disposable local PostgreSQL')
def test_encrypted_restore(tmp_path):
    port = int(os.environ['SNAPSHOT_QA_PORT'])
    prefix = f'postgresql://postgres:qa-only-test@127.0.0.1:{port}/'
    source, target = ['qa_' + uuid4().hex for _ in range(2)]
    for name in (source, target):
        subprocess.run(['createdb', name], env=dump_env(prefix + 'postgres'), check=True)
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-c',
                    "CREATE TABLE stories (voice bytea); INSERT INTO stories VALUES ('original');"],
                   env=dump_env(prefix + source), check=True)
    identity = tmp_path / 'key'
    subprocess.run(['age-keygen', '-pq=false', '-o', identity], check=True)
    public = subprocess.check_output(['age-keygen', '-y', identity], text=True).strip()
    folder = tmp_path / 'uploads'
    folder.mkdir()
    (folder / 'sample').write_bytes(b'local')
    path = build_snapshot(tmp_path, public, prefix + source, Storage(), 'test', {'uploads': folder})
    extracted = tmp_path / 'extracted'
    restore_to_empty_directory(path, identity, extracted)
    subprocess.run(['pg_restore', '--schema=public', '--exit-on-error', '--no-owner', '--no-acl', '-d', target,
                    extracted / 'database.dump'], env=dump_env(prefix + target), check=True)
    assert subprocess.check_output(['psql', '-XAtc', "SELECT convert_from(voice,'UTF8') FROM stories"],
                                   env=dump_env(prefix + target)).strip() == b'original'
    assert (extracted / 'storage/photos/test.jpg').read_bytes() == b'photo'
    assert (extracted / 'uploads/sample').read_bytes() == b'local'
    with pytest.raises(FileExistsError):
        restore_to_empty_directory(path, identity, extracted)
    path.write_bytes(path.read_bytes()[:-1])
    with pytest.raises(ValueError):
        restore_to_empty_directory(path, identity, tmp_path / 'corrupt')
