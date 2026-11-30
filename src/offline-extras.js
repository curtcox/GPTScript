/* Preserve locally cached wllama browser model weights across offline app updates. */
self.FragmentKitOfflineConfig = {
  preserveCache: name => name.startsWith('gptscriptonline-ai-models-'),
};
