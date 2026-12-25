"""Build an offline gallery. Only internal paths are included, never upload directories."""
from pathlib import Path
from html import escape
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "previews"
TYPES = {
    "Снимки": "png jpg jpeg webp avif gif svg",
    "Видео": "mp4 mov webm",
    "Макеты": "html htm",
    "Документы": "pdf",
}
KINDS = {ext: name for name, group in TYPES.items() for ext in group.split()}


def render():
    items = []
    for path in OUT.rglob("*"):
        if path.is_symlink() or not path.is_file() or path == OUT / "index.html":
            continue
        if not path.resolve().is_relative_to(OUT):
            continue
        name = path.relative_to(OUT).as_posix()
        kind = KINDS.get(path.suffix[1:].lower())
        if kind:
            items.append((path.stat().st_mtime, name, kind))
    cards = []
    for _, name, kind in sorted(items, reverse=True):
        url = quote(name)
        thumb = (f'<img loading="lazy" decoding="async" src="{url}" alt="">'
                 if kind == 'Снимки' else f'<span>{kind}</span>')
        cards.append(f'<a href="{url}" target="_blank" rel="noopener" data-kind="{kind}">'
                     f'{thumb}<small>{escape(name)}</small></a>')
    options = ''.join(f'<option>{kind}</option>' for kind in TYPES)
    return TEMPLATE.replace('<!--options-->', options).replace('<!--cards-->', '\n'.join(cards))


TEMPLATE = """<!doctype html>
<html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Превью · vspomin.ai</title>
<style>
body{margin:0 auto;max-width:1500px;background:#191715;color:#f7ebdc;font:16px system-ui;padding:0 4vw 40px}
h1{font:36px Georgia;margin-bottom:8px}header{display:flex;position:sticky;top:0;gap:10px;align-items:center;flex-wrap:wrap;padding:16px 0;background:#191715}
input,select{background:#292522;color:inherit;border:1px solid #75644c;padding:12px;border-radius:12px;font:inherit}
input{min-width:135px;flex:1}main{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))}
a{background:#25211e;color:inherit;border-radius:14px;overflow:hidden;text-decoration:none}
a:hover,a:focus{outline:2px solid #efc688}img,span{display:grid;place-items:center;color:#efc688;object-fit:contain;width:100%;height:215px;background:#100f0e}
small{display:block;padding:12px;overflow-wrap:anywhere}output{color:#efc688}
</style>
<h1>Превью · vspomin.ai</h1>
<header><input type="search" aria-label="Поиск по имени или папке" placeholder="Название или папка">
<select aria-label="Формат"><option value="">Все форматы</option><!--options--></select>
<output aria-live="polite"></output></header>
<main><!--cards--></main>
<script>
const query=document.querySelector('input'), format=document.querySelector('select')
const cards=Array.from(document.links)
function filter(){
  const term=query.value.trim().toLowerCase()
  let n=0
  for (const card of cards){
    card.hidden=!!((format.value && card.dataset.kind!==format.value) || !card.textContent.toLowerCase().includes(term))
    if(!card.hidden)n++
  }
  document.querySelector('output').textContent=n+' / '+cards.length
}
query.oninput=format.onchange=filter
filter()
</script></html>"""

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    (OUT / "index.html").write_text(render(), encoding="utf-8")
