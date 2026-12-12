// Run through the actual SDK 57 consumers, including their CJS entry points.
const assert = require("node:assert/strict")
const { createRequire } = require("node:module")
const router = createRequire(require.resolve("expo-router"))
const query = router("query-string")
const params = { code: "a+b/c==", city: "Hồ Chí Minh", q: "nail & mi", next: "/tim?q=50%" }
assert.deepEqual({ ...query.parse(query.stringify(params)) }, params)
assert.deepEqual(query.parse("a=1&a=2").a, ["1", "2"])
assert.equal(query.parse("name=%C4%91%E1%BA%B9p").name, "đẹp")
assert.doesNotThrow(() => query.parse("q=%E1%BB&x=%ZZ"))

const svg = createRequire(require.resolve("react-native-svg"))
const select = svg("css-select")
const { Element } = createRequire(svg.resolve("css-select"))("domhandler")
const path = new Element("path", { class: "logo", fill: "#fff" })
const root = new Element("svg", {}, [path])
path.parent = root
assert.deepEqual(select.default('svg > path.logo[fill="#fff"]:not(.hidden)', root), [path])
assert.deepEqual(select.default("path.hidden", root), [])

const expo = createRequire(require.resolve("expo"))
expo("@expo/fingerprint").createFingerprintAsync(process.cwd()).then(({ hash, sources }) => {
  assert.ok(sources.length && hash)
  console.log("Router, SVG, Expo fingerprint OK", hash)
})
