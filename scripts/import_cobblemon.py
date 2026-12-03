"""Import the 50 Cobblemon models used by the game from the pinned Modrinth JAR."""

import argparse
import hashlib
import json
import random
import re
import struct
import subprocess
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZipFile


VERSION = "1.8.4F"
SOURCE = "https://modrinth.com/mod/cobblemon/version/PdOzYHKU"
DOWNLOAD = (
    "https://cdn.modrinth.com/data/MdwFAVRL/versions/PdOzYHKU/"
    "Cobblemon-fabric-1.8.4%2B1.21.1.jar"
)
SHA512 = (
    "8ba3bc7eb0bb6d52309ca339dfc9fb11adcffebe36d183e0a8df7c8e741edbcbc436"
    "c60cc877fd2b42aa224670825cf4f55946676b58ecf0e998f9feae2173c2"
)
ASSETS = "assets/cobblemon/"
BEDROCK = ASSETS + "bedrock/pokemon/"
SPECIES = "data/cobblemon/species/"
LICENSE_URL = "https://creativecommons.org/licenses/by-nc/3.0/"
SEED = 20261203
COUNT = 50


def read_json(jar, path):
    return json.loads(jar.read(path).decode("utf-8-sig"))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def cobblemon_path(reference, relative_to, suffix=""):
    if isinstance(reference, str) and reference.startswith("cobblemon:"):
        return relative_to + reference.removeprefix("cobblemon:") + suffix
    return ""


def matching_texture(jar, path, size):
    try:
        with jar.open(path) as texture:
            header = texture.read(24)
    except KeyError:
        return False
    return (
        header.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
        and struct.unpack(">II", header[16:24]) == size
    )


def catalog_candidates(jar):
    names = set(jar.namelist())
    localization = read_json(jar, ASSETS + "lang/en_us.json")
    species = {
        PurePosixPath(path).stem: read_json(jar, path)
        for path in sorted(names)
        if path.startswith(SPECIES) and path.endswith(".json")
    }
    for path in sorted(names):
        if not path.startswith(BEDROCK + "resolvers/") or not path.endswith("_base.json"):
            continue
        resolver = read_json(jar, path)
        key = resolver.get("species", "").removeprefix("cobblemon:")
        if not re.fullmatch(r"[a-z0-9_]+", key):
            continue

        definition = species.get(key, {})
        dex = definition.get("nationalPokedexNumber")
        if not definition.get("implemented") or not isinstance(dex, int) or not 1 <= dex <= 1025:
            continue

        variants = resolver.get("variations", [])
        normal = next((option for option in variants if option.get("aspects") == []), {})
        if normal.get("layers"):
            continue

        folder = PurePosixPath(path).parent.name
        models = f"{BEDROCK}models/{folder}/"
        model = cobblemon_path(normal.get("model"), models, ".json")
        texture = cobblemon_path(normal.get("texture"), ASSETS)
        license_path = models + "license"
        if not {model, texture, license_path} <= names:
            continue

        geometry = read_json(jar, model).get("minecraft:geometry", [])
        if len(geometry) != 1 or not any(bone.get("cubes") for bone in geometry[0].get("bones", [])):
            continue

        dimensions = geometry[0]["description"]
        size = dimensions.get("texture_width"), dimensions.get("texture_height")
        if not matching_texture(jar, texture, size):
            continue

        files = {"model.geo.json": model, "texture.png": texture}
        public_path = f"cobblemon/{key}/"
        row = {
            "key": key,
            "name": localization.get(f"cobblemon.species.{key}.name", definition["name"]),
            "dex": dex,
            "model": public_path + "model.geo.json",
            "texture": public_path + "texture.png",
        }
        shiny = next((option for option in variants if option.get("aspects") == ["shiny"]), {})
        shiny_model = shiny.get("model", normal.get("model"))
        shiny_texture = cobblemon_path(shiny.get("texture"), ASSETS)
        if not shiny.get("layers") and shiny_model == normal.get("model") and matching_texture(jar, shiny_texture, size):
            row["shinyTexture"] = public_path + "shiny.png"
            files["shiny.png"] = shiny_texture

        animation = f"{BEDROCK}animations/{folder}/{key}.animation.json"
        if animation in names:
            clips = read_json(jar, animation).get("animations", {})
            idle = next((clip for clip in clips if clip.endswith(".ground_idle")), None)
            if idle:
                row["idleAnimation"] = idle
                row["animation"] = public_path + "animations.json"
                files["animations.json"] = animation

        yield row, files, license_path


def import_catalog(jar_path, root):
    digest = hashlib.sha512()
    with jar_path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != SHA512:
        raise ValueError("O SHA-512 do JAR difere da versão oficial fixada.")

    with ZipFile(jar_path) as jar:
        pool = {row["dex"]: (row, files, license_path) for row, files, license_path in catalog_candidates(jar)}
        if len(pool) < COUNT:
            raise ValueError(f"A versão fornece somente {len(pool)} espécies compatíveis.")

        sampled = sorted(random.Random(SEED).sample(sorted(pool), COUNT))
        selected = [pool[dex] for dex in sampled]
        licenses = {jar.read(license_path) for _, _, license_path in selected}
        if len(licenses) != 1:
            raise ValueError("As licenças dos modelos selecionados não são idênticas.")

        target = root / "public" / "cobblemon"
        notices = []
        for row, files, license_path in selected:
            target_folder = target / row["key"]
            target_folder.mkdir(parents=True, exist_ok=True)
            for destination, original in files.items():
                (target_folder / destination).write_bytes(jar.read(original))
            notices.append({"key": row["key"], "originalFiles": files, "originalLicense": license_path})

        (target / "LICENSE-CC-BY-NC-3.0.txt").write_bytes(licenses.pop())
        write_json(target / "credits.json", {
            "author": "Cobblemon Team and contributors (Cobbled Studios)",
            "project": "Cobblemon",
            "projectUrl": "https://cobblemon.com/",
            "version": VERSION,
            "versionUrl": SOURCE,
            "sha512": SHA512,
            "license": "Creative Commons Attribution-NonCommercial 3.0 Unported",
            "licenseUrl": LICENSE_URL,
            "licenseFile": "LICENSE-CC-BY-NC-3.0.txt",
            "changes": "Original resource bytes copied into renamed files. No changes to the artwork.",
            "sampleSeed": SEED,
            "eligibleSpecies": len(pool),
            "pokemon": notices,
        })
        write_json(root / "src" / "config" / "pokemonCatalog.json", [row for row, _, _ in selected])
        print(f"Imported {COUNT} species from {len(pool)} with compatible geometry and textures.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jar", type=Path, help="Use a local copy of the official 1.8.4F JAR.")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    if args.jar:
        import_catalog(args.jar, root)
        return

    with tempfile.TemporaryDirectory(prefix="cobblemon-import-") as temporary:
        jar = Path(temporary) / "cobblemon.jar"
        subprocess.run(["curl", "--fail", "--location", "--retry", "2", "--output", str(jar), DOWNLOAD], check=True)
        import_catalog(jar, root)


if __name__ == "__main__":
    main()
