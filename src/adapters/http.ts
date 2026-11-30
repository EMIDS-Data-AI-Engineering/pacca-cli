const TIMEOUT_MS = 2000;

export const answers = async (url: string, timeoutMs = TIMEOUT_MS) => {
  try {
    await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    return true;
  } catch (error) {
    if (
      error instanceof TypeError ||
      (error instanceof DOMException && error.name === "TimeoutError")
    ) {
      return false;
    }

    throw error;
  }
};
