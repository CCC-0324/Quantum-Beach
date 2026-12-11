"""把 palm_tree.glb 以 base64 內嵌進 palm_tree_test.html（可重複執行）。

用法：python models/embed_glb.py [模型.glb] [測試頁.html]
"""
import base64
import os
import re
import sys

here = os.path.dirname(os.path.abspath(__file__))
glb = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "palm_tree.glb")
html = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "palm_tree_test.html")

data = base64.b64encode(open(glb, "rb").read()).decode("ascii")
lines = "\n".join(data[i:i + 120] for i in range(0, len(data), 120))
page = open(html, encoding="utf-8").read()
pat = re.compile(r'(<script id="glb" type="application/octet-stream">)(.*?)(</script>)', re.S)
if not pat.search(page):
    sys.exit("找不到 <script id=\"glb\"> 區塊")
page = pat.sub(lambda m: m.group(1) + "\n" + lines + "\n" + m.group(3), page, count=1)
open(html, "w", encoding="utf-8").write(page)
print(f"embedded {os.path.basename(glb)} ({len(data)} base64 chars) into {os.path.basename(html)}")
