interface Named {
  _id: string;
  displayName?: string | undefined;
}

/** What an account is called: the name it was given, unless two share it; else its address. */
export function accountName(account: Named & { email: string }, all: readonly Named[]): string {
  const name = account.displayName?.trim();
  return name && !all.some((a) => a._id !== account._id && a.displayName?.trim() === name)
    ? name
    : account.email;
}
