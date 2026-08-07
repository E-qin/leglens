"""Apply a known lower-body vertical stretch to an authorized test image."""
from argparse import ArgumentParser
from pathlib import Path

from PIL import Image


def main() -> None:
    parser = ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--hip-line", type=float, default=0.46)
    parser.add_argument("--factor", type=float, default=1.35)
    args = parser.parse_args()

    if not 0.25 <= args.hip_line <= 0.75:
        parser.error("--hip-line must be between 0.25 and 0.75")
    if not 1.0 < args.factor <= 1.6:
        parser.error("--factor must be greater than 1.0 and at most 1.6")

    source = Image.open(args.input).convert("RGB")
    split = round(source.height * args.hip_line)
    upper = source.crop((0, 0, source.width, split))
    lower = source.crop((0, split, source.width, source.height))
    lower = lower.resize(
        (lower.width, round(lower.height * args.factor)),
        Image.Resampling.BICUBIC,
    )

    result = Image.new("RGB", (source.width, upper.height + lower.height))
    result.paste(upper, (0, 0))
    result.paste(lower, (0, upper.height))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    result.save(args.output)
    print(args.output)


if __name__ == "__main__":
    main()
