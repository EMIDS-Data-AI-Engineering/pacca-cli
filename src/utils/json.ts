export const parseJson = (text: string) => {
  try {
    const value: unknown = JSON.parse(text);

    return { ok: true, value } as const;
  } catch (error) {
    return { error, ok: false } as const;
  }
};
