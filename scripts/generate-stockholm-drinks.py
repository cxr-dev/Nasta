"""Generate the Stockholm drinks index from a BBBike OpenStreetMap PBF.

Install osmium (tested with 4.4.0), then run from the project root:
  curl -fLo /tmp/Stockholm.osm.pbf https://download.bbbike.org/osm/bbbike/Stockholm/Stockholm.osm.pbf
  python scripts/generate-stockholm-drinks.py /tmp/Stockholm.osm.pbf
Review the date and venue count before committing. OSM data is under ODbL.
"""
import json
import re
import sys
from pathlib import Path

import osmium

WINE = re.compile(r"vinbar|wine[ -]?bar|naturvin|natural wine|enoteca|vinoteca|wine lounge", re.I)
COCKTAIL = re.compile(r"cocktail|speakeasy|mixology|aperitivo|martini|negroni|highball", re.I)
OTHER_BAR = re.compile(r"irish pub|sports bar|olearys|bishop arms|pitchers", re.I)
AMENITIES = {"bar", "pub", "restaurant", "cafe", "nightclub"}
BARS = {"bar", "pub", "nightclub"}


def classify(tags):
    name = tags.get("name", "").strip()
    if not name or OTHER_BAR.search(name) or tags.get("amenity") not in AMENITIES:
        return None
    if tags.get("live_music") == "yes" or tags.get("karaoke") == "yes":
        return None
    cuisine = tags.get("cuisine", "").lower().split(";")
    bar_type = tags.get("bar", "").lower()
    is_bar = tags.get("amenity") in BARS

    def matches(type_, regex):
        return bar_type == type_ or type_ in cuisine or bool(regex.search(name)) or (
            is_bar and (tags.get("drink:" + type_) == "yes" or tags.get(type_) == "yes")
        )

    wine, cocktail = matches("wine", WINE), matches("cocktail", COCKTAIL)
    return "both" if wine and cocktail else "wine" if wine else "cocktail" if cocktail else None


def main():
    source = sys.argv[1]
    reader = osmium.io.Reader(source)
    version = reader.header().get("osmosis_replication_timestamp")[:10]
    reader.close()
    if not version:
        raise ValueError("Missing refresh date in the extract header")

    entries = []
    for obj in osmium.FileProcessor(source).with_locations():
        category = classify(obj.tags)
        if not category:
            continue
        if obj.is_node():
            coords = [obj.location] if obj.location.valid() else []
            kind = "node"
        elif obj.is_way():
            coords = [node.location for node in obj.nodes if node.location.valid()]
            kind = "way"
        else:
            continue
        if not coords:
            continue
        latitudes, longitudes = [c.lat for c in coords], [c.lon for c in coords]
        lat = round((min(latitudes) + max(latitudes)) / 2, 5)
        lon = round((min(longitudes) + max(longitudes)) / 2, 5)
        tags = obj.tags
        address = " ".join(filter(None, [tags.get("addr:street"), tags.get("addr:housenumber")]))
        entries.append([f"{kind}-{obj.id}", tags["name"].strip(), lat, lon, category, address])

    if len(entries) < 10:
        raise ValueError(f"Only {len(entries)} entries; refusing to replace the current index")
    entries.sort(key=lambda e: (e[1].casefold(), e[0]))
    target = Path("src/data/stockholmOsmDrinkIndex.json")
    if target.exists() and json.loads(target.read_text(encoding="utf-8"))["asOf"] > version:
        raise ValueError(f"Extract from {version} is older than the bundled index")
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps({"asOf": version, "venues": entries}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(target)
    print(f"{len(entries)} entries as of {version} → {target}")


if __name__ == "__main__":
    main()
