# Images

## Logo

**timezone-logo.svg** - The application logo featuring a globe with time zones and a clock.
- Vector SVG format for crisp rendering at any size
- Used for branding and as a favicon candidate

## Social Media Preview Image

No social preview PNG is currently committed. The page therefore uses title,
description and URL metadata without an image. Do not add an image reference
until the asset exists and has been checked.

**Specifications for social preview images:**
- Dimensions: 1200 × 630 pixels (optimal for Facebook/LinkedIn/Twitter)
- Format: PNG or JPG
- File size: Under 1 MB
- Content: Should clearly represent the tool's purpose
- Text: Should be readable even when thumbnail is small

## Map Data

The old unverified world-map SVGs were removed. The optional participant map
now draws generated land-outline geometry from a pinned Natural Earth 1:110m
source. The generated path lives in `src/world-land-path.js`, and the shared
projection lives in `src/world-map.js`. See
[docs/WORLD_MAP.md](../docs/WORLD_MAP.md) for the dataset, licence, projection,
generation command, and size record.
