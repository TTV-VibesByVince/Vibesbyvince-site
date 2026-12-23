# QR Code generator (qrcodegen)

Turns text into the grid of a QR code. By Project Nayuki
(https://www.nayuki.io/page/qr-code-generator-library), MIT licence (see
LICENSE). From https://github.com/nayuki/QR-Code-generator, file
`typescript-javascript/qrcodegen.ts` at commit
`9a217d443937f60cc56c1458c39a211d7f2d3af5`.

`qrcodegen.js` is that file with only the TypeScript types removed
(`esbuild qrcodegen.ts --target=es2020`). It makes no network requests.
Used by `js/streamers-qr.js`.
