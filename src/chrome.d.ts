declare const chrome: {
  runtime: {
    getURL(path: string): string;
    onInstalled: { addListener(fn: () => void): void };
    onStartup: { addListener(fn: () => void): void };
  };
  action: {
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
    setBadgeTextColor(details: { color: string }): Promise<void>;
    setBadgeText(details: { text: string }): Promise<void>;
  };
  storage: {
    local: {
      get(key: string): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
    onChanged: {
      addListener(fn: (changes: Record<string, unknown>, area: string) => void): void;
    };
  };
};
