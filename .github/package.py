"""Build the manual and Foundry ZIPs from tracked runtime files only."""
from pathlib import Path
import json
import subprocess
import zipfile

paths = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
runtime = {"module.json", "README.txt", "atlas.css", "Build-Scene-Index.cmd", "build-scene-index.ps1"}
directories = ["Czepeku/Maps/", "Czepeku/Scenes/", "FA/fa_battlemaps/Maps/", "FA/fa-battlemaps/images/"]
for name in paths:
    if name.endswith(".mjs") and "/" not in name:
        runtime.add(name)
    if name.startswith(("scene-data/", "FA/")) and name.endswith(".json"):
        json.loads(Path(name).read_bytes())
        runtime.add(name)
    if name.startswith("scene-data/Snowy/") and name.endswith("/groups.json"):
        directories.append("Snowy/" + Path(name).parent.name + "/maps/")

manifest = json.loads(Path("module.json").read_bytes())
repository = "https://github.com/dattebae64/Map-Atlas"
version = manifest["version"]
installer = "map-atlas-foundry.zip"
if manifest["manifest"] != f"{repository}/releases/latest/download/module.json":
    raise ValueError("Unexpected manifest URL")
if manifest["download"] != f"{repository}/releases/download/v{version}/{installer}":
    raise ValueError("Update the versioned download URL in module.json")


def package(filename, prefix):
    with zipfile.ZipFile(filename, "x", zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(runtime):
            archive.write(name, prefix + name)
        for folder in directories:
            archive.writestr(prefix + folder, b"")
    with zipfile.ZipFile(filename) as archive:
        for name in runtime:
            if archive.read(prefix + name) != Path(name).read_bytes():
                raise ValueError(name)


# Foundry installs into a directory named by the module ID. The manual archive
# is unpacked one directory higher, into Data/modules/.
package(installer, "")
package("map-atlas.zip", "map-atlas/")
