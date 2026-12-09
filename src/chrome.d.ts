/** Minimal Chrome extension API surface used by this extension. */

declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      tab?: unknown;
    }

    interface LastError {
      message?: string;
    }

    interface Port {
      readonly name: string;
      postMessage(message: unknown): void;
      disconnect(): void;
      readonly onMessage: {
        addListener(listener: (message: unknown, port: Port) => void): void;
      };
      readonly onDisconnect: {
        addListener(listener: (port: Port) => void): void;
      };
    }

    const lastError: LastError | undefined;

    function connect(connectInfo?: { name?: string }): Port;

    const onConnect: {
      addListener(listener: (port: Port) => void): void;
    };
  }
}
