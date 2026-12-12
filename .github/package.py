"""Build the installable ZIP from tracked runtime files only."""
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

with zipfile.ZipFile("map-atlas.zip", "x", zipfile.ZIP_DEFLATED) as archive:
    for name in sorted(runtime):
        archive.write(name, "map-atlas/" + name)
    for folder in directories:
        archive.writestr("map-atlas/" + folder, b"")
with zipfile.ZipFile("map-atlas.zip") as archive:
    for name in runtime:
        if archive.read("map-atlas/" + name) != Path(name).read_bytes():
            raise ValueError(name)
