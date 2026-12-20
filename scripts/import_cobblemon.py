"""Extract the pinned Cobblemon release and index the vendored Pokémon models."""

import argparse
from collections import defaultdict
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZipFile


VERSION = "1.8.4F"
SOURCE = "https://modrinth.com/mod/cobblemon/version/PdOzYHKU"
JAR_NAME = "Cobblemon-fabric-1.8.4+1.21.1.jar"
DOWNLOAD = "https://cdn.modrinth.com/data/MdwFAVRL/versions/PdOzYHKU/Cobblemon-fabric-1.8.4%2B1.21.1.jar"
SHA512 = (
    "8ba3bc7eb0bb6d52309ca339dfc9fb11adcffebe36d183e0a8df7c8e741edbcbc436"
    "c60cc877fd2b42aa224670825cf4f55946676b58ecf0e998f9feae2173c2"
)
ASSETS = "assets/cobblemon/"
BEDROCK = ASSETS + "bedrock/pokemon/"
GENERIC = ASSETS + "bedrock/generic/"
SPECIES = "data/cobblemon/species/"
SUBSTITUTE_MODEL = GENERIC + "models/substitute.geo.json"
SUBSTITUTE_TEXTURE = ASSETS + "textures/pokemon/substitute.png"
SUBSTITUTE_ANIMATION = GENERIC + "animations/substitute.animation.json"
ART_SOURCE = "https://gitlab.com/cable-mc/cobblemon-assets"
ART_REVISION = "158bca53d4c4e8609efee882537b4cb8fe76b31d"
ART_DIR = "blockbench/pokemon/"
SOURCE_MODELS = {
    "yveltal": "gen6/0717_yveltal",
    "buzzwole": "gen7/0794_buzzwole",
}
# Keep identifiers used by existing browser saves, even where Cobblemon uses a different spelling.
LEGACY_IDS = {key.replace("-", ""): key for key in """
    ho-oh hakamo-o jangmo-o kommo-o tapu-bulu tapu-fini tapu-koko tapu-lele type-null mr-rime
    brute-bonnet chien-pao chi-yu flutter-mane gouging-fire great-tusk iron-boulder iron-bundle
    iron-crown iron-hands iron-jugulis iron-leaves iron-moth iron-thorns iron-treads iron-valiant
    raging-bolt roaring-moon sandy-shocks scream-tail slither-wing ting-lu walking-wake wo-chien
""".split()}


def read_json(jar, path):
    return json.loads(jar.read(path).decode("utf-8-sig"))


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


def public_path(path):
    return "cobblemon/jar/" + path


def resource_id(reference):
    return reference.removeprefix("cobblemon:")


def texture_file(reference):
    # Animated texture frames are preserved. The prize shows the first frame.
    if isinstance(reference, dict):
        reference = reference["frames"][0]
    return ASSETS + resource_id(reference)


def references_for(jar, files):
    models = {
        PurePosixPath(path).stem: path
        for path in files if path.startswith(BEDROCK + "models/") and path.endswith(".geo.json")
    }
    animations = defaultdict(list)
    for path in files:
        if path.startswith(BEDROCK + "animations/") and path.endswith(".animation.json"):
            animations[PurePosixPath(path).parent.name].append(path)

    references = {}
    for path in files:
        if not path.startswith(BEDROCK + "resolvers/") or not path.endswith(".json"):
            continue
        resolver = read_json(jar, path)
        if resolver.get("order") != 0:
            continue
        key = resource_id(resolver["species"])
        base = next(variant for variant in resolver["variations"] if not variant["aspects"])
        folder = PurePosixPath(path).parent.name
        model = models[resource_id(base["model"])]
        texture = texture_file(base["texture"])
        if texture not in files:
            raise ValueError(f"Missing texture for {key}: {texture}")
        row = {"model": public_path(model), "texture": public_path(texture)}

        choices = []
        for animation in animations[folder]:
            for clip in read_json(jar, animation).get("animations", {}):
                pose = clip.rsplit(".", 1)[-1]
                if pose not in ("ground_idle", "idle", "air_idle", "water_idle", "standing_idle"):
                    continue
                priority = (not clip.startswith(f"animation.{key}."), pose != "ground_idle", clip)
                choices.append((priority, animation, clip))
        if choices:
            _, animation, clip = min(choices)
            row.update(animation=public_path(animation), idleAnimation=clip)

        references[key] = row
    return references


def is_pokemon_resource(path):
    return (
        path.startswith((BEDROCK, ASSETS + "textures/pokemon/"))
        or path == ASSETS + "textures/item/poke_balls/poke_ball.png"
        or (path.startswith(GENERIC) and "substitute" in PurePosixPath(path).name)
    )


def source_references(public, release_references):
    references, credits = {}, []
    for key, folder in SOURCE_MODELS.items():
        if key in release_references:
            continue
        path = "cobblemon/source/" + ART_DIR + folder + "/"
        model = path + key + ".geo.json"
        texture = path + key + ".png"
        animation = path + key + ".animation.json"
        license_path = path + "LICENSE"
        for resource in (model, texture, animation, license_path):
            if not (public / resource).is_file():
                raise ValueError(f"Missing vendored Cobblemon source asset: {resource}")
        idle = f"animation.{key}.ground_idle"
        animations = json.loads((public / animation).read_text(encoding="utf-8"))["animations"]
        if idle not in animations:
            raise ValueError(f"Missing source animation: {idle}")
        references[key] = {
            "model": model, "texture": texture, "animation": animation, "idleAnimation": idle,
        }
        credits.append({
            "species": key,
            "source": f"{ART_SOURCE}/-/tree/{ART_REVISION}/{ART_DIR}{folder}",
            "author": "Cobblemon Team and contributors",
            "license": license_path,
        })
    return references, credits


def addon_references(public, existing_references):
    addon_dir = "cobblemon/addons/"
    sources = json.loads((public / addon_dir / "sources.json").read_text(encoding="utf-8"))
    references = {}
    credits = []
    for pack, source in sources.items():
        species = []
        for key, assets in source["species"].items():
            if key in existing_references:
                continue
            if key in references:
                raise ValueError(f"Multiple addon models selected for {key}")
            row = {}
            for field in ("model", "texture", "animation", "textureOverlay"):
                if field == "textureOverlay" and field not in assets:
                    continue
                path = addon_dir + pack + "/" + assets[field]
                if not (public / path).is_file():
                    raise ValueError(f"Missing vendored addon asset: {path}")
                row[field] = path
            idle = assets["idleAnimation"]
            animations = json.loads((public / row["animation"]).read_bytes())["animations"]
            if not animations.get(idle, {}).get("bones"):
                raise ValueError(f"Missing addon animation for {key}: {idle}")
            references[key] = {**row, "idleAnimation": idle}
            species.append(LEGACY_IDS.get(key, key))
        if species:
            credits.append({**source, "species": species})
    return references, credits


def evolution_families(species_data):
    neighbors = {key: set() for key in species_data}
    for key, species in species_data.items():
        for form in (species, *species.get("forms", [])):
            related = [evolution["result"] for evolution in form.get("evolutions", [])]
            if form.get("preEvolution"):
                related.append(form["preEvolution"])
            for reference in related:
                # The rest of the property string describes a form, not a separate species.
                target = resource_id(reference.split()[0])
                if target not in neighbors:
                    continue
                neighbors[key].add(target)
                neighbors[target].add(key)

    families = []
    visited = set()
    for key in species_data:
        if key in visited:
            continue
        component = []
        pending = [key]
        while pending:
            member = pending.pop()
            if member in visited:
                continue
            visited.add(member)
            component.append(member)
            pending.extend(neighbors[member] - visited)
        if len(component) >= 3:
            component.sort(key=lambda member: species_data[member]["nationalPokedexNumber"])
            families.append([LEGACY_IDS.get(member, member) for member in component])
    return families


def import_catalog(jar_path, root):
    digest = hashlib.sha512()
    with jar_path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != SHA512:
        raise ValueError("O SHA-512 do JAR difere da versão oficial fixada.")

    with ZipFile(jar_path) as jar:
        public = root / "public"
        files = {info.filename for info in jar.infolist() if not info.is_dir()}
        references = references_for(jar, sorted(files))
        release_count = len(references)
        source_models, source_credits = source_references(public, references)
        references.update(source_models)
        addon_models, addon_credits = addon_references(public, references)
        references.update(addon_models)
        localization = read_json(jar, ASSETS + "lang/en_us.json")
        fallback = {
            "model": public_path(SUBSTITUTE_MODEL),
            "texture": public_path(SUBSTITUTE_TEXTURE),
            "animation": public_path(SUBSTITUTE_ANIMATION),
            "idleAnimation": "animation.substitute.ground_idle",
            "substitute": True,
        }
        catalog = []
        species_data = {}
        for path in sorted(files):
            if not path.startswith(SPECIES) or not path.endswith(".json"):
                continue
            key = PurePosixPath(path).stem
            species = read_json(jar, path)
            species_data[key] = species
            catalog.append({
                "key": LEGACY_IDS.get(key, key),
                "name": localization.get(f"cobblemon.species.{key}.name", species["name"]),
                "dex": species["nationalPokedexNumber"],
                **references.get(key, fallback),
            })
        catalog.sort(key=lambda row: row["dex"])
        if len({row["key"] for row in catalog}) != len(catalog) or len({row["dex"] for row in catalog}) != len(catalog):
            raise ValueError("Duplicated species in the Cobblemon catalogue.")
        if unknown := addon_models.keys() - species_data.keys():
            raise ValueError(f"Unknown addon species: {sorted(unknown)}")

        resources = sorted(path for path in files if is_pokemon_resource(path))
        for path in resources:
            relative = PurePosixPath(path)
            if ".." in relative.parts:
                raise ValueError(f"Invalid archive path: {path}")
            target = public / public_path(path)
            target.parent.mkdir(parents=True, exist_ok=True)
            with jar.open(path) as original, target.open("wb") as output:
                shutil.copyfileobj(original, output)

        assets = public / "cobblemon"
        (assets / "LICENSE-Cobblemon.txt").write_bytes(jar.read("LICENSE"))
        (assets / "LICENSE-CC-BY-NC-3.0.txt").write_bytes(jar.read(BEDROCK + "models/0001_bulbasaur/license"))
        write_json(assets / "credits.json", {
            "author": "Cobblemon Team and contributors (Cobbled Studios)",
            "projectUrl": "https://cobblemon.com/",
            "version": VERSION,
            "versionUrl": SOURCE,
            "sha512": SHA512,
            "artLicense": ART_SOURCE + "/-/blob/master/LICENSE",
            "changes": "Original asset bytes and notices are preserved. Assets come from jar/, source/, and the separately licensed addons/.",
            "species": len(catalog),
            "speciesWithModels": len(references),
            "speciesWithModelsInRelease": release_count,
            "sourceModels": source_credits,
            "addonModels": addon_credits,
            "geometryFiles": sum(path.endswith(".geo.json") for path in resources),
            "animationFiles": sum(path.endswith(".animation.json") for path in resources),
            "resources": len(resources),
        })
        write_json(root / "src" / "config" / "pokemonCatalog.json", catalog)
        write_json(root / "src" / "config" / "pokemonEvolutionFamilies.json", evolution_families(species_data))
        print(f"Imported {len(catalog)} species ({release_count} release models, {len(source_models)} source models, {len(addon_models)} addon models, {len(catalog) - len(references)} substitutes) and {len(resources)} release files.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jar", type=Path, help="Use a local copy of the official release.")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    if args.jar:
        import_catalog(args.jar, root)
        return

    with tempfile.TemporaryDirectory(prefix="cobblemon-import-") as temporary:
        jar = Path(temporary) / JAR_NAME
        subprocess.run(["curl", "--fail", "--location", "--retry", "2", "--output", str(jar), DOWNLOAD], check=True)
        import_catalog(jar, root)


if __name__ == "__main__":
    main()
