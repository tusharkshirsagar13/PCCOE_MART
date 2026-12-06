import { Request, Response } from "express";
import { transporter } from "../../utils/mailer";

export const otpStore = new Map<string, { otp: string; expiresAt: number }>();

export const sendOtp = async (req: Request, res: Response) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ msg: "Email is required." });
  }

  if (!email.endsWith("@pccoepune.org")) {
    return res
      .status(400)
      .json({ msg: "Only PCCOE college emails are allowed." });
  }

  const sender = process.env.EMAIL_FROM?.trim() || process.env.EMAIL_USER?.trim();
  if (!sender || /@smtp-brevo\.com$/i.test(sender)) {
    console.error("OTP email requires a verified EMAIL_FROM address.");
    return res.status(503).json({ msg: "OTP email is temporarily unavailable." });
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes

  otpStore.set(email, { otp, expiresAt });

  try {
    await transporter.sendMail({
      from: { name: "PCCOE Mart", address: sender },
      to: email,
      subject: "Your OTP for PCCOE Mart Signup",
      text: `Your OTP is ${otp}. It expires in 5 minutes.`,
    });

    return res.status(200).json({ msg: "OTP sent to your PCCOE email." });
  } catch (error) {
    console.log(error);
    return res.status(500).json({ msg: "Failed to send OTP email." });
  }
};
