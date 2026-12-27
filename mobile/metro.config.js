// The native app shares the Pokédex logic through @pokedex/core
// (packages/pokedex-core, linked with a file: dependency). Metro watches that
// folder; a bare import from a core file resolves from this app's
// node_modules, so the bundle never picks up a second copy of anything.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const core = path.resolve(__dirname, "../packages/pokedex-core");
const config = getDefaultConfig(__dirname);

config.watchFolders = [core];
// The generated Rust bindings import their runtime as @ubjs/core, the new name
// of the runtime inside uniffi-bindgen-react-native (the same files).
const renamed = { "@ubjs/core": "uniffi-bindgen-react-native" };
const isBare = (name) => !name.startsWith(".") && !path.isAbsolute(name);
config.resolver.resolveRequest = (context, requested, platform) => {
  const moduleName = renamed[requested] ?? requested;
  const fromCore = context.originModulePath.startsWith(core + path.sep);
  if (fromCore && isBare(moduleName)) {
    return context.resolveRequest(
      { ...context, originModulePath: path.join(__dirname, "index.js") },
      moduleName,
      platform
    );
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
