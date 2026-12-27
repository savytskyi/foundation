export class AccessToken {
  constructor(..._args: any[]) {}

  addGrant(_grant: any) {}

  async toJwt() {
    return 'mock-token';
  }
}

export class WebhookReceiver {
  constructor(..._args: any[]) {}

  receive(_body: string, _auth: string) {
    return { event: 'mock', room: { name: 'mock-room' } } as any;
  }
}
