"""Build the two Atlas archives and both independent converter editions."""
from pathlib import Path
import base64
import html
import json
import re
import subprocess
import zipfile

paths = set(subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0"))
core = ["document-paths.mjs", "converter-paths.mjs", "converter-media.mjs",
        "converter-files.mjs", "converter-ui.mjs"]
vendor = "vendor/mediabunny.min.mjs"
shared = {*core, vendor, "vendor/mediabunny-LICENSE.txt", "vendor/NOTICE.txt",
          "converter.css", "converter-settings.mjs"}
runtime = {*shared, "module.json", "README.txt", "atlas.css", "Build-Scene-Index.cmd", "build-scene-index.ps1"}
for name in paths:
    if name.endswith(".mjs") and "/" not in name and name != "converter-entry.mjs":
        runtime.add(name)
    if name == "FA/index.json" or (name.startswith(("scene-data/", "FA/catalog/")) and name.endswith(".json")):
        json.loads(Path(name).read_bytes())
        runtime.add(name)

repository = "https://github.com/dattebae64/Map-Atlas"
version = json.loads(Path("module.json").read_bytes())["version"]
installer = "map-atlas-foundry.zip"
separate = "vtt-media-converter.zip"
for manifest, filename in [("module.json", installer), ("converter-module.json", separate)]:
    data = json.loads(Path(manifest).read_bytes())
    if data["version"] != version or data["manifest"] != f"{repository}/releases/latest/download/{manifest}":
        raise ValueError(f"Unexpected version or manifest URL in {manifest}")
    if data["download"] != f"{repository}/releases/download/v{version}/{filename}":
        raise ValueError(f"Update the versioned download URL in {manifest}")


def package(filename, files, prefix=""):
    if files - paths:
        raise ValueError(files - paths)
    names = {name: prefix + ("module.json" if name == "converter-module.json" else name) for name in files}
    with zipfile.ZipFile(filename, "x", zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(files):
            archive.write(name, names[name])
    with zipfile.ZipFile(filename) as archive:
        for name in files:
            if archive.read(names[name]) != Path(name).read_bytes():
                raise ValueError(name)


package(installer, runtime)
package("map-atlas.zip", runtime, "map-atlas/")
package(separate, shared | {"converter-entry.mjs", "converter-module.json"})

# file:// blocks local ES module imports. Inline the five modules in dependency
# order and put the original, lazily imported WebM dependency in a data URL.
code = "\n".join(Path(name).read_text() for name in core)
code = re.sub(r'^import \{.*?\} from "\./[^"]+";$|^export ', "", code, flags=re.MULTILINE)
if re.search(r"^import |^export |</script", code, re.IGNORECASE | re.MULTILINE):
    raise ValueError("Check standalone converter imports")
encoded = base64.b64encode(Path(vendor).read_bytes()).decode()
source = f'import("./{vendor}")'
if code.count(source) != 1:
    raise ValueError("Check video dependency")
code = code.replace(source, f'import("data:text/javascript;base64,{encoded}")')
notice = html.escape(Path("vendor/NOTICE.txt").read_text() + "\n" + Path("vendor/mediabunny-LICENSE.txt").read_text())
standalone = f"""<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Конвертер WebP и WebM · {version}</title>
<style>
* {{ box-sizing:border-box }}
body {{ max-width:660px; margin:5vh auto; padding:0 12px; background:#0b141c; color:#b7c8d6; font:14px system-ui }}
main .vtt-converter {{ max-height:none }}
details {{ margin:20px auto }}
details pre {{ white-space:pre-wrap; overflow-wrap:anywhere }}
summary {{ cursor:pointer }}
{Path('converter.css').read_text()}
</style></head>
<body><main></main><details><summary>VTT Media Converter {version} · Mediabunny · MPL 2.0</summary>
<pre>{notice}</pre></details><script type="module">
{code}
document.querySelector("main").append(makeConverter());
</script></body></html>
"""
with Path("vtt-media-converter.html").open("x", encoding="utf-8") as output:
    output.write(standalone)
subprocess.run(["node", "--input-type=module", "--check"], input=code, text=True, check=True)
