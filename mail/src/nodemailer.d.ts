/** The little of nodemailer that Mail uses (it ships without types; @types/nodemailer is not installed). */
declare module 'nodemailer' {
  export type Address = { name?: string; address: string }
  export type MailOptions = {
    from?: string | Address; to?: string; cc?: string; subject?: string; text?: string
    inReplyTo?: string; references?: string; messageId?: string; date?: Date; headers?: Record<string, string>
  }
  export type Envelope = { from: string; to: string[] }
  export type Transporter = {
    sendMail(o: { envelope: Envelope; raw: Buffer }): Promise<{ messageId?: string; accepted: unknown[]; rejected: unknown[] }>
    verify(): Promise<true>
    close(): void
  }
  export function createTransport(o: {
    host: string; port: number; secure: boolean; auth: { user: string; pass: string }
    connectionTimeout?: number; greetingTimeout?: number; socketTimeout?: number; requireTLS?: boolean
  }): Transporter
}
declare module 'nodemailer/lib/mail-composer' {
  import type { MailOptions } from 'nodemailer'
  type Node = { build(): Promise<Buffer>; getEnvelope(): { from: string; to: string[] }; messageId(): string }
  export default class MailComposer {
    constructor(o: MailOptions)
    compile(): Node
  }
}
