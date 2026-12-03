#!/usr/bin/env python3
"""Stamp a new version on every page so phones and the TV pick up a release at once.
Run before each commit that changes the app:  python3 bump.py
Each page carries the version it was built with, asks the site for version.txt (never cached) and,
if they differ, reloads itself at a fresh address. Scripts and styles carry the version in their address."""
import re, time, pathlib
ver = time.strftime("%Y%m%d%H%M%S", time.gmtime())
check = ('<script id="lifeos-version">window.LIFE_OS_V="%s";fetch("version.txt?"+Date.now(),{cache:"no-store"}).then(function(r){return r.ok?r.text():""})'
         '.then(function(v){v=v.trim();if(v&&v!==window.LIFE_OS_V&&location.search.indexOf("v="+v)<0)location.replace(location.pathname+"?v="+v+location.hash)}).catch(function(){})</script>') % ver
for f in ["index.html", "intray.html", "assistant.html", "activity.html", "tv.html"]:
    p = pathlib.Path(f); s = p.read_text(encoding="utf-8")
    s = re.sub(r'\n  <script id="lifeos-version">.*?</script>', "", s, flags=re.S)
    s = re.sub(r'((?:src|href)="(?!https?:)[^"?]+\.(?:js|css))(?:\?v=\d+)?"', r'\1?v=%s"' % ver, s)
    s = s.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  ' + check, 1)
    p.write_text(s, encoding="utf-8")
pathlib.Path("version.txt").write_text(ver + "\n")
print(ver)
