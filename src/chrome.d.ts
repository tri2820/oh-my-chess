/** Minimal Chrome extension API surface used by this extension. */

declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      tab?: unknown;
    }

    interface LastError {
      message?: string;
    }

    const lastError: LastError | undefined;

    function sendMessage(message: unknown, callback: (response: unknown) => void): void;

    const onMessage: {
      addListener(
        listener: (
          message: unknown,
          sender: MessageSender,
          respond: (response: unknown) => void,
        ) => boolean | void,
      ): void;
    };
  }
}
