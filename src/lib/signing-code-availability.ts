export class SigningCodeRateLimitError extends Error {
  constructor(public readonly retryAt: string) {
    super("Du har begärt fem signeringskoder under den senaste perioden. Nästa möjliga tid visas nedan.");
    this.name = "SigningCodeRateLimitError";
  }
}

export class SigningCodeRestartRequired extends Error {
  constructor() {
    super("Den tidigare kodbegäran är inte längre aktuell. Begär en ny kod.");
    this.name = "SigningCodeRestartRequired";
  }
}
