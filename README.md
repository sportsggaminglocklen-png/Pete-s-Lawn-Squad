# New Brothers Restaurant & Deli

Website redesign for the restaurant at 31 Maple Street, Danvers, MA. Static files with no build step: open `index.html`, or upload the folder to any static host.

- `index.html`: the whole site, including the full menu, plus the search-engine data in the `application/ld+json` block
- `styles.css`: colors and spacing are the variables at the top
- `script.js`: phone menu, menu chapters, reveals and the daily dinner highlight, today's hours
- `assets/img/plate-*.webp`: dishes cut out of the restaurant's own photos
- `PRODUCT.md`: confirmed facts, and what is still undecided

If the hours change, update the hours table, the `data-today` line and `openingHoursSpecification` in `index.html`.

The menu and prices were copied from the restaurant's Clover ordering site in December 2026. They do not update by themselves: when Clover changes, change the matching line in `index.html`. Each chapter has its own link, such as `#greek` or `#seafood`.
