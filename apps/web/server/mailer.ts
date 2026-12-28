// 注册验证码如何送达用户：通过 SMTP 的真实邮件（nodemailer，延迟加载，因此未配置的
// 服务器不为其付出任何代价），或记录验证码的开发回退实现。

import type { Transporter } from 'nodemailer';
import type { Note } from './middleware.ts';

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
}

export interface Mailer {
  /** 设置 `LTZJ_WEB_SMTP_*` 后为 `smtp`；`dev` 表示验证码会被记录并作为 devCode 返回。 */
  readonly mode: 'smtp' | 'dev';
  /** 发送验证码。已配置 SMTP 但邮件发不出去时抛出异常。 */
  sendCode(email: string, code: string): Promise<void>;
}

export function createMailer(options: { smtp?: SmtpConfig }, note: Note): Mailer {
  if (options.smtp === undefined) {
    return {
      mode: 'dev',
      sendCode: (email, code) => {
        note(`dev: no SMTP configured — ${email} 的注册验证码是 ${code}（也应答在接口的 devCode 里）`);
        return Promise.resolve();
      },
    };
  }
  const smtp = options.smtp;
  let transportPromise: Promise<Transporter> | undefined;
  const transport = async (): Promise<Transporter> => {
    transportPromise ??= import('nodemailer').then((nodemailer) =>
      nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: smtp.user === undefined ? undefined : { user: smtp.user, pass: smtp.pass ?? '' },
      }),
    );
    try {
      return await transportPromise;
    } catch (error) {
      transportPromise = undefined; // 拨号失败不应被永久记住
      throw error;
    }
  };
  return {
    mode: 'smtp',
    sendCode: async (email, code) => {
      const mailer = await transport();
      await mailer.sendMail({
        from: smtp.from,
        to: email,
        subject: `LTZJ 控制台注册验证码 ${code}`,
        text: `你的注册验证码是 ${code}，10 分钟内有效。不是你在注册的话，忽略这封邮件就好。`,
      });
    },
  };
}
