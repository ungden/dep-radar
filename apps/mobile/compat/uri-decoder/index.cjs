// query-string 7 (Expo Router 57) calls require("decode-uri-component") as a
// function. The security-fixed decoder is ESM and exposes that function as default.
module.exports = require("uri-decoder-esm").default
