/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BASE_PATH?: string;
  readonly VITE_STATIC_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __NOS_VERSION__: string;
