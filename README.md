# Actuarial AI Monitor

A public index of actuarial AI updates, case studies, tools, and research. GitHub Pages serves `docs/`. Public snapshots originate in a local collection and editorial workflow.

- [Updates and globe](docs/index.html)
- [Source directory](docs/sources/index.html)
- [Quarterly Radar](docs/radar/index.html)

- [JSON feed](docs/data/updates.json)
- [IAA-AITF contribution review](docs/data/iaa-brief.md)
- [Quarterly Radar Markdown archive](docs/data/quarterly-radar.md)

To preview the site from this repository, run `python -m http.server 8765 --bind 127.0.0.1 --directory docs`. Made with [Natural Earth](https://www.naturalearthdata.com/) land data.

The globe uses [Natural Earth 1:110m boundaries](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson) and the bundled D3 geographic projection library. Counts by country or region use publisher locations recorded in the public feed. International and unclassified sources are included in the directory and overall totals.

The Updates page reads a lightweight filter index and loads details for up to 15 matching updates per page. Sources reads its own catalog. Quarterly Radar reads the selected quarter and offers a Markdown download for that quarter. The local monitoring build generates these files alongside the full public JSON feed.
