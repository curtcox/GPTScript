/* The pinned Fragment Kit. Only this file and kit-ai.mjs name its folder, so moving to a new version starts here. */
export * from '../vendor/fragment-kit-v0.12.1/src/index.js';

export const loadExecutionSDK = () => import('../vendor/fragment-kit-v0.12.1/vendor/hashbin-sdk-v0.4.0.mjs?execution');
