"""Create the CC0 fictional text for Mycel lesson 16, entirely offline."""
import random
from itertools import product
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "site/public/mycel/learn/ai/data"
PLACES = (
    "reed pond", "willow grove", "stone bridge", "fern path", "pine hill", "apple orchard",
    "quiet beach", "moss garden", "rock pool", "sandy bank", "old barn", "clover field",
    "deep valley", "muddy trail", "oak wood", "lily pond", "small cave", "empty mill",
    "flower patch", "river bend", "cedar ridge", "green meadow", "wooden gate", "gravel road",
)
ANIMALS = ("fox", "hare", "mouse", "otter", "badger", "hedgehog", "frog", "squirrel")
OBJECTS = (
    "round pebble", "white shell", "smooth twig", "red leaf", "fallen feather", "pine cone",
    "blue ribbon", "silver bell", "small basket", "yellow flower", "striped stone", "dry seed",
    "wooden spoon", "soft moss", "bean pod", "green acorn",
)
TIMES = ("at dawn", "after lunch", "before dusk", "by moonlight", "after the rain", "at sunrise")
STORIES = (
    "The {animal} found a {object} near the {place} {when}. It carried the treasure home to share.",
    "{when}, the {animal} took a {object} to the {place}. It set the gift where a friend would see it.",
    "A {object} lay beside the {place} {when}. The {animal} stopped to look, then left it there.",
    "The {animal} walked past the {place} {when}. It dropped a {object} and followed its tracks back.",
    "The {animal} hid a {object} by the {place} {when}. It came back the next day to find it.",
    "{when}, a {object} rolled toward the {place}. The {animal} caught it just before it fell.",
    "A tiny {animal} sat near the {place} {when}. It drew a circle in the dirt with a {object}.",
    "The {animal} lost a {object} at the {place} {when}. A friend found it and brought it home.",
)


def main():
    records = list(product(PLACES, ANIMALS, OBJECTS, TIMES, STORIES))
    random.Random(16).shuffle(records)
    train_bytes = val_bytes = 0
    with (OUT / "small-train.txt").open("w", encoding="ascii", newline="\n") as train, (
        OUT / "small-val.txt"
    ).open("w", encoding="ascii", newline="\n") as val:
        for i, (place, animal, object_, when, story) in enumerate(records):
            line = story.format(place=place, animal=animal, object=object_, when=when)
            line = line[0].upper() + line[1:] + "\n"
            if i % 10 == 9:
                val_bytes += val.write(line)
            else:
                train_bytes += train.write(line)
            if train_bytes + val_bytes >= 5_000_000:
                break
    print(f"train {train_bytes:,} bytes, validation {val_bytes:,} bytes")


if __name__ == "__main__":
    main()
