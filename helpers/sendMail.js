require('dotenv/config');
const nodemailer = require('nodemailer');
const logger = require('../config/logger'); // 👈 path apne project ke hisab se adjust kar

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT),
  secure: true, // ✅ for 465
  auth: {
    user: process.env.SMTP_MAIL,
    pass: process.env.SMTP_PASS,
  },
});

// ✅ transporter verify (server start pe call kar sakta hai)
transporter.verify((error, success) => {
  if (error) {
    logger.error(`SMTP Connection Failed: ${error.message}`);
  } else {
    logger.info("SMTP Server is ready to send emails");
  }
});

const sendMail = async (email, otp, subject = 'Verify your email - OTP') => {
  try {
    logger.info(`Sending email to ${email}`);

    const info = await transporter.sendMail({
      from: `"Verification Code" <${process.env.SMTP_MAIL}>`,
      to: email,
      subject,
      html: `
        <h2>Email Verification</h2>
        <p>Your OTP is:</p>
        <h1>${otp}</h1>
        <p>OTP is valid for 5 minutes</p>
      `,
    });

    logger.info(`Email sent successfully to ${email} | MessageId: ${info.messageId}`);

    return info;
  } catch (error) {
    logger.error(`Email sending failed to ${email} | Error: ${error.message}`);
    throw error; // important for controller handling
  }
};

module.exports = { sendMail };