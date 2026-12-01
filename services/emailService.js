import nodemailer from "nodemailer";

// Local SMTP transporter (for development)
const smtpTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT) || 587,
    secure: false,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
});

const sendViaResend = async ({ to, subject, html }) => {
    try {
        const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                from: "Difwa <noreply@difwa.com>",
                to: Array.isArray(to) ? to : [to],
                subject,
                html
            })
        });
        const body = await res.json();
        if (!res.ok) {
            console.error("Resend API error:", JSON.stringify(body));
            return false;
        }
        console.log("Email sent via Resend, id:", body.id);
        return true;
    } catch (err) {
        console.error("Resend fetch failed:", err.message);
        return false;
    }
};

const sendViaSmtp = async ({ to, subject, html }) => {
    try {
        await smtpTransporter.sendMail({
            from: `"Difwa" <${process.env.SMTP_USER}>`,
            to: Array.isArray(to) ? to.join(",") : to,
            subject,
            html
        });
        return true;
    } catch (err) {
        console.error("SMTP error:", err.message);
        return false;
    }
};

// If RESEND_API_KEY is set → use Resend (works on Railway + local)
// Otherwise → fall back to Gmail SMTP (local dev without Resend key)
const sendEmail = async ({ to, subject, html }) => {
    if (process.env.RESEND_API_KEY) {
        return sendViaResend({ to, subject, html });
    }
    return sendViaSmtp({ to, subject, html });
};

export const sendWelcomeEmail = async (email, name) => {
    try {
        await sendEmail({
            to: email,
            subject: "Welcome to Difwa Water",
            html: `<div style="font-family: Arial; padding:20px;">
                <h2>Welcome to Difwa Water, ${name}!</h2>
                <p>We're excited to have you join our premium water distribution network.</p>
                <p>Stay hydrated!</p>
                <p><strong>The Difwa Water Team</strong></p>
            </div>`
        });
    } catch (error) {
        console.error("Error sending welcome email:", error);
    }
};

export const sendInviteEmail = async (email, password, roleName) => {
    try {
        return await sendEmail({
            to: email,
            subject: "Invitation to Join Difwa Admin Panel",
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: #3b82f6;">Welcome to Difwa!</h2>
                <p>You have been invited to join the Difwa Admin Panel as a <strong>${roleName}</strong>.</p>
                <div style="background-color: #f3f4f6; padding: 15px; border-radius: 5px; margin: 20px 0;">
                    <p><strong>Email:</strong> ${email}</p>
                    <p><strong>Temporary Password:</strong> ${password}</p>
                </div>
                <p>Please login and change your password upon your first login.</p>
                <p style="color: #9ca3af; font-size: 0.75rem; text-align:center;">© 2026 Difwa. All rights reserved.</p>
            </div>`
        });
    } catch (error) {
        console.error("Error sending invitation email:", error);
        return false;
    }
};

export const sendOtpEmail = async (email, otp) => {
    try {
        return await sendEmail({
            to: email,
            subject: "Your One-Time Password (OTP) for Difwa",
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: #3b82f6;">Verification Required</h2>
                <p>Your OTP for verification is:</p>
                <div style="text-align: center; font-size: 2rem; font-weight: bold; letter-spacing: 5px; color: #3b82f6; margin: 30px 0;">
                    ${otp}
                </div>
                <p>This code will expire in 10 minutes.</p>
                <p style="color: #6b7280; font-size: 0.875rem;">If you did not request this OTP, please ignore this email.</p>
            </div>`
        });
    } catch (error) {
        console.error("Error sending OTP email:", error);
        return false;
    }
};

export const sendMarketingEmail = async (emails, subject, htmlContent) => {
    try {
        return await sendEmail({ to: emails, subject, html: htmlContent });
    } catch (error) {
        console.error("Error sending bulk marketing email:", error);
        return false;
    }
};

// Where late-delivery alerts are sent
const ADMIN_ALERT_EMAIL = process.env.ADMIN_ALERT_EMAIL || "difwaservices@gmail.com";

export const sendOrderDelayEmail = async ({ orderId, slot, minutesLeft, vendorName, vendorPhone, customerName, customerPhone, amount }) => {
    const overdue = minutesLeft < 0;
    const whenText = overdue ? `${Math.abs(minutesLeft)} minutes OVERDUE` : `${minutesLeft} minutes left`;
    const adminUrl = "https://difwa-admin-vendor-web.vercel.app/admin/orders";
    try {
        return await sendEmail({
            to: ADMIN_ALERT_EMAIL,
            subject: `${overdue ? "🚨 OVERDUE" : "⚠️ Late"} Delivery — Order ${orderId} (${slot})`,
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: ${overdue ? "#b91c1c" : "#d97706"};">${overdue ? "🚨 Order Overdue" : "⚠️ Delivery Running Late"}</h2>
                <p>An order is not delivered and its slot is about to lapse.</p>
                <div style="background:#f8fafc; padding:15px; border-radius:8px; margin:18px 0; border:1px solid #eef2f6;">
                    <p style="margin:6px 0;"><strong>Order:</strong> ${orderId}</p>
                    <p style="margin:6px 0;"><strong>Slot:</strong> ${slot} <span style="color:${overdue ? "#b91c1c" : "#d97706"}; font-weight:bold;">(${whenText})</span></p>
                    <p style="margin:6px 0;"><strong>Amount:</strong> ₹${amount}</p>
                    <p style="margin:6px 0;"><strong>Vendor:</strong> ${vendorName}${vendorPhone ? ` (${vendorPhone})` : ""}</p>
                    <p style="margin:6px 0;"><strong>Customer:</strong> ${customerName || "N/A"}${customerPhone ? ` (${customerPhone})` : ""}</p>
                </div>
                <p>Call the vendor to confirm, or reassign the order to another vendor from the admin panel.</p>
                <a href="${adminUrl}" style="display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:8px;margin-top:8px;">Open Orders</a>
            </div>`
        });
    } catch (error) {
        console.error("Error sending order delay email:", error);
        return false;
    }
};

export const sendOrderCancelledEmail = async ({ email, name, orderId, prepaid }) => {
    try {
        return await sendEmail({
            to: email,
            subject: `Your Difwa order ${orderId} was cancelled`,
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color:#b91c1c;">Order Cancelled</h2>
                <p>Hi ${name || "there"},</p>
                <p>We're sorry — your order <strong>${orderId}</strong> could not be delivered in its time slot and has been <strong>cancelled</strong>.</p>
                ${prepaid
                    ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:14px;margin:16px 0;color:#92400e;"><strong>💸 Your refund is in process</strong> and will be credited to your Difwa wallet shortly.</div>`
                    : `<p>No payment was taken for this order, so there is nothing to refund.</p>`}
                <p>We apologise for the inconvenience and appreciate your patience.</p>
                <p><strong>— Team Difwa</strong></p>
            </div>`
        });
    } catch (error) {
        console.error("Error sending cancellation email:", error);
        return false;
    }
};

export const sendRefundEmail = async ({ email, name, orderId, amount }) => {
    try {
        return await sendEmail({
            to: email,
            subject: `Refund of ₹${amount} for order ${orderId}`,
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color:#047857;">Refund Completed 💸</h2>
                <p>Hi ${name || "there"},</p>
                <p>Your refund for the cancelled order <strong>${orderId}</strong> has been processed.</p>
                <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;padding:16px;margin:16px 0;text-align:center;">
                    <p style="margin:0;color:#065f46;font-size:1.4rem;"><strong>₹${amount}</strong> added to your Difwa wallet</p>
                </div>
                <p>Thank you for choosing Difwa.</p>
                <p><strong>— Team Difwa</strong></p>
            </div>`
        });
    } catch (error) {
        console.error("Error sending refund email:", error);
        return false;
    }
};

// Sent to the customer the moment a one-time/app order is placed.
export const sendOrderPlacedEmail = async ({ email, customerName, orderId, items = [], totalAmount = 0, deliveryFee = 0, paymentMethod, deliverySlot }) => {
    if (!email) return false;
    const isCod = paymentMethod === "Cash";
    const grandTotal = (Number(totalAmount || 0) + Number(deliveryFee || 0)).toFixed(2);
    const itemRows = (items || []).map(it => `
        <tr>
            <td style="padding:8px 14px;font-size:14px;color:#374151;">${it.quantity}× ${it.name || "Item"}</td>
            <td style="padding:8px 14px;font-size:14px;color:#111827;font-weight:600;text-align:right;">₹${(((it.price || 0) * (it.quantity || 0)) || 0).toFixed(2)}</td>
        </tr>`).join("");
    try {
        return await sendEmail({
            to: email,
            subject: `🧾 Order Confirmed — ${orderId}`,
            html: `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #eef2f6;border-radius:16px;overflow:hidden;background:#fff;">
                <div style="background:linear-gradient(135deg,#1d4ed8,#0d47a1);padding:30px 36px;text-align:center;">
                    <p style="margin:0;color:#bfdbfe;font-size:13px;letter-spacing:2px;text-transform:uppercase;">Difwa — Order Confirmed</p>
                    <h1 style="margin:8px 0 0;color:#fff;font-size:26px;font-weight:700;">🧾 Thanks for your order!</h1>
                </div>
                <div style="padding:30px 36px;">
                    <p style="font-size:16px;color:#374151;">Hi <strong>${customerName || "there"}</strong>,</p>
                    <p style="font-size:15px;color:#374151;line-height:1.7;">Your order <strong>${orderId}</strong> has been placed successfully and the vendor has been notified.</p>
                    <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
                        <tr style="background:#f8fafc;"><td colspan="2" style="padding:12px 14px;font-size:11px;font-weight:700;color:#374151;letter-spacing:1.5px;text-transform:uppercase;">Order Summary</td></tr>
                        ${itemRows}
                        <tr style="border-top:1px solid #e5e7eb;"><td style="padding:8px 14px;font-size:13px;color:#6b7280;">Delivery Fee</td><td style="padding:8px 14px;font-size:13px;color:#111827;text-align:right;">₹${Number(deliveryFee || 0).toFixed(2)}</td></tr>
                        <tr style="background:#f0f9ff;border-top:2px solid #e5e7eb;"><td style="padding:12px 14px;font-size:15px;font-weight:700;color:#0369a1;">Grand Total</td><td style="padding:12px 14px;font-size:18px;font-weight:800;color:#0369a1;text-align:right;">₹${grandTotal}</td></tr>
                    </table>
                    <div style="background:#f8fafc;border-radius:10px;padding:16px 18px;margin:18px 0;">
                        ${deliverySlot ? `<p style="margin:0 0 8px;font-size:14px;color:#374151;">⏰ <strong>Delivery Slot:</strong> ${deliverySlot}</p>` : ""}
                        <p style="margin:0;font-size:14px;color:#374151;">💳 <strong>Payment:</strong> ${isCod
                            ? `<span style="color:#d97706;font-weight:700;">Cash on Delivery</span> — please keep ₹${grandTotal} ready for the rider.`
                            : `Paid via Difwa Wallet ✅`}</p>
                    </div>
                    <p style="font-size:14px;color:#6b7280;line-height:1.7;">We'll let you know as soon as your order is on its way. Stay hydrated!</p>
                    <p style="margin-top:28px;font-size:15px;color:#374151;"><strong>— Team Difwa 💧</strong></p>
                </div>
                <div style="background:#f8fafc;border-top:1px solid #f1f5f9;padding:18px;text-align:center;font-size:11px;color:#94a3b8;">© 2026 Difwa Water Services. All rights reserved.</div>
            </div>`
        });
    } catch (error) {
        console.error("Error sending order placed email:", error);
        return false;
    }
};

// Sent to the customer once the rider marks the order delivered.
export const sendOrderDeliveredEmail = async ({ email, customerName, orderId, totalAmount = 0, paymentMethod }) => {
    if (!email) return false;
    const isCod = paymentMethod === "Cash";
    try {
        return await sendEmail({
            to: email,
            subject: `✅ Order Delivered — ${orderId}`,
            html: `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #eef2f6;border-radius:16px;overflow:hidden;background:#fff;">
                <div style="background:linear-gradient(135deg,#059669,#065f46);padding:30px 36px;text-align:center;">
                    <p style="margin:0;color:#a7f3d0;font-size:13px;letter-spacing:2px;text-transform:uppercase;">Difwa — Order Delivered</p>
                    <h1 style="margin:8px 0 0;color:#fff;font-size:26px;font-weight:700;">🎉 Delivered!</h1>
                </div>
                <div style="padding:30px 36px;">
                    <p style="font-size:16px;color:#374151;">Hi <strong>${customerName || "there"}</strong>,</p>
                    <p style="font-size:15px;color:#374151;line-height:1.7;">Your order <strong>${orderId}</strong> has been delivered. We hope you enjoy it!</p>
                    <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:20px;margin:22px 0;text-align:center;">
                        <p style="margin:0;color:#065f46;font-size:14px;font-weight:600;">Order Total</p>
                        <p style="margin:6px 0 0;color:#059669;font-size:2rem;font-weight:800;">₹${Number(totalAmount || 0).toFixed(2)}</p>
                        <p style="margin:6px 0 0;color:#047857;font-size:13px;">${isCod ? "Paid in cash on delivery ✅" : "Paid via Difwa Wallet ✅"}</p>
                    </div>
                    <p style="font-size:14px;color:#6b7280;line-height:1.7;">Thank you for choosing Difwa. We'd love to deliver to you again soon!</p>
                    <p style="margin-top:28px;font-size:15px;color:#374151;"><strong>— Team Difwa 💧</strong></p>
                </div>
                <div style="background:#f8fafc;border-top:1px solid #f1f5f9;padding:18px;text-align:center;font-size:11px;color:#94a3b8;">© 2026 Difwa Water Services. All rights reserved.</div>
            </div>`
        });
    } catch (error) {
        console.error("Error sending order delivered email:", error);
        return false;
    }
};

export const sendLowStockEmail = async (email, productName, stockCount) => {
    try {
        return await sendEmail({
            to: email,
            subject: `Low Stock Alert: ${productName}`,
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: #ef4444;">🚨 Low Stock Alert</h2>
                <p>Your product <strong>${productName}</strong> is running low on stock.</p>
                <div style="background-color: #fef2f2; padding: 15px; border-radius: 5px; margin: 20px 0; border: 1px solid #fee2e2;">
                    <p style="color: #b91c1c; font-size: 1.2rem; margin: 0;"><strong>Current Stock: ${stockCount}</strong> ${stockCount <= 0 ? ' (OUT OF STOCK)' : ''}</p>
                </div>
                <p>Please update your inventory as soon as possible to continue receiving orders.</p>
            </div>`
        });
    } catch (error) {
        console.error("Error sending low stock email:", error);
        return false;
    }
};

export const sendSupportNotificationEmail = async (emails, subject, message, appUser, ticketId) => {
    const name = appUser?.fullName || "N/A";
    const email = appUser?.email || "N/A";
    const phone = appUser?.phoneNumber || "N/A";
    const userId = appUser?._id?.toString() || "N/A";
    const timestamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" });

    const adminPanelUrl = `https://difwa-admin-vendor-web.vercel.app/admin/support-requests`;
    const userProfileUrl = `https://difwa-admin-vendor-web.vercel.app/admin/users`;

    const mailOptions = {
        from: `"Difwa Notification System 💧" <${process.env.SMTP_USER}>`,
        bcc: emails,
        subject: `[Support Alert] New Request: ${subject}`,
        html: `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Support Request</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6fb;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:30px 0;">
    <tr>
      <td align="center">
        <table width="620" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#1a73e8,#0d47a1);padding:32px 36px;text-align:center;">
              <p style="margin:0;color:#90caf9;font-size:13px;letter-spacing:2px;text-transform:uppercase;">Difwa Help Center</p>
              <h1 style="margin:8px 0 0;color:#ffffff;font-size:26px;font-weight:700;">New Support Request</h1>
              <p style="margin:8px 0 0;color:#bbdefb;font-size:14px;">A user has submitted a help request via the Difwa App</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:32px 36px;">

              <!-- Customer Details -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
                <tr>
                  <td style="padding-bottom:10px;border-bottom:2px solid #e3f2fd;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#1a73e8;letter-spacing:2px;text-transform:uppercase;">👤 Customer Details</p>
                  </td>
                </tr>
                <tr><td style="padding-top:14px;">
                  <table width="100%" cellpadding="6" cellspacing="0">
                    <tr style="background:#f8faff;">
                      <td style="width:30%;font-size:13px;color:#5f6368;font-weight:600;border-radius:4px 0 0 4px;padding:10px 14px;">Name</td>
                      <td style="font-size:14px;color:#1a1a2e;font-weight:500;padding:10px 14px;">${name}</td>
                    </tr>
                    <tr>
                      <td style="width:30%;font-size:13px;color:#5f6368;font-weight:600;padding:10px 14px;">Email</td>
                      <td style="font-size:14px;color:#1a1a2e;padding:10px 14px;">${email}</td>
                    </tr>
                    <tr style="background:#f8faff;">
                      <td style="width:30%;font-size:13px;color:#5f6368;font-weight:600;padding:10px 14px;">Phone</td>
                      <td style="font-size:14px;color:#1a1a2e;padding:10px 14px;">${phone}</td>
                    </tr>
                    <tr>
                      <td style="width:30%;font-size:13px;color:#5f6368;font-weight:600;padding:10px 14px;">User ID</td>
                      <td style="font-size:13px;color:#888;font-family:monospace;padding:10px 14px;">${userId}</td>
                    </tr>
                  </table>
                </td></tr>
              </table>

              <!-- Request Details -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
                <tr>
                  <td style="padding-bottom:10px;border-bottom:2px solid #e3f2fd;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#1a73e8;letter-spacing:2px;text-transform:uppercase;">📩 Request Details</p>
                  </td>
                </tr>
                <tr><td style="padding-top:14px;">
                  <table width="100%" cellpadding="6" cellspacing="0">
                    <tr style="background:#f8faff;">
                      <td style="width:30%;font-size:13px;color:#5f6368;font-weight:600;padding:10px 14px;">Ticket ID</td>
                      <td style="font-size:13px;color:#888;font-family:monospace;padding:10px 14px;">${ticketId}</td>
                    </tr>
                    <tr>
                      <td style="width:30%;font-size:13px;color:#5f6368;font-weight:600;padding:10px 14px;">Subject</td>
                      <td style="font-size:14px;color:#1a1a2e;font-weight:600;padding:10px 14px;">${subject}</td>
                    </tr>
                    <tr style="background:#f8faff;">
                      <td style="width:30%;font-size:13px;color:#5f6368;font-weight:600;padding:10px 14px;">Submitted At</td>
                      <td style="font-size:13px;color:#444;padding:10px 14px;">${timestamp} IST</td>
                    </tr>
                  </table>
                  <!-- Message Box -->
                  <div style="margin-top:16px;background:#f0f4ff;border-left:4px solid #1a73e8;border-radius:6px;padding:16px 20px;">
                    <p style="margin:0 0 6px;font-size:12px;color:#1a73e8;font-weight:700;text-transform:uppercase;letter-spacing:1px;">Message</p>
                    <p style="margin:0;font-size:14px;color:#333;line-height:1.7;white-space:pre-wrap;">"${message}"</p>
                  </div>
                </td></tr>
              </table>

              <!-- Quick Actions -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
                <tr>
                  <td style="padding-bottom:10px;border-bottom:2px solid #e3f2fd;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#1a73e8;letter-spacing:2px;text-transform:uppercase;">⚡ Quick Actions</p>
                  </td>
                </tr>
                <tr><td style="padding-top:16px;">
                  <table cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="padding:4px 0;">
                        <a href="${adminPanelUrl}" style="display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 20px;border-radius:8px;margin-right:10px;">👉 Open Help Requests</a>
                        <a href="${userProfileUrl}" style="display:inline-block;background:#f1f3f4;color:#333;text-decoration:none;font-size:13px;font-weight:600;padding:10px 20px;border-radius:8px;">👤 View Users</a>
                      </td>
                    </tr>
                  </table>
                </td></tr>
              </table>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8faff;border-top:1px solid #e8eaf6;padding:20px 36px;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9e9e9e;">This is an automated alert from <strong>Difwa System</strong>. Do not reply directly to this email.</p>
              <p style="margin:6px 0 0;font-size:13px;color:#1a73e8;font-weight:600;">— Difwa Notification System 💧</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
        `,
    };

    try {
        return await sendEmail({ to: emails, subject: `[Support Alert] New Request: ${subject}`, html: mailOptions.html });
    } catch (error) {
        console.error("Error sending support notification email:", error);
        return false;
    }
};

export const sendEmailUpdateNotification = async (email, name) => {
    const mailOptions = {
        from: `"Difwa Water" <${process.env.SMTP_USER}>`,
        to: email,
        subject: "Your Difwa Account Email has been Updated",
        html: `
            <div style="font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 0; border: 1px solid #eef2f6; border-radius: 20px; overflow: hidden; background-color: #ffffff; color: #374151; line-height: 1.6;">
                <!-- Header -->
                <div style="background-color: #f8fafc; padding: 30px; text-align: center; border-bottom: 1px solid #f1f5f9;">
                    <div style="font-size: 28px; font-weight: 900; color: #1e40af; margin-bottom: 5px; letter-spacing: -1px;">DIFWA WATER</div>
                    <div style="color: #64748b; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 2px;">Account Security Alert</div>
                </div>

                <div style="padding: 40px 30px;">
                    <h2 style="color: #111827; margin-top: 0; font-size: 20px;">Hi ${name},</h2>
                    
                    <p style="font-size: 16px; color: #4b5563;">Your email address has been successfully updated on your Difwa account.</p>
                    
                    <p style="color: #4b5563;">Thank you for trusting <strong>Difwa</strong> for your essential water services.</p>
                    
                    <div style="background-color: #fff1f2; border-left: 4px solid #e11d48; padding: 20px; margin: 30px 0; border-radius: 12px;">
                        <p style="margin: 0; font-size: 14px; color: #9f1239; font-weight: 500;">
                            <strong>🔒 Security Notice:</strong> If you did not authorize this change, please contact our support team immediately to secure your account.
                        </p>
                    </div>

                    <div style="background-color: #f0f9ff; border-radius: 16px; padding: 25px; margin-top: 30px;">
                        <p style="font-weight: 700; color: #0369a1; margin-top: 0; margin-bottom: 15px; font-size: 15px; text-transform: uppercase; letter-spacing: 0.5px;">Maximize your experience:</p>
                        <div style="margin-bottom: 5px;">
                            <p style="margin: 12px 0; font-size: 15px;">🚀 <strong>Get the App:</strong> <a href="https://play.google.com/store/apps/details?id=com.difmo.difwa" style="color: #0284c7; text-decoration: none; font-weight: 600;">Download on Play Store</a></p>
                            <p style="margin: 12px 0; font-size: 15px;">🌐 <strong>Our Website:</strong> <a href="https://www.difwa.com/" style="color: #0284c7; text-decoration: none; font-weight: 600;">www.difwa.com</a></p>
                        </div>
                    </div>

                    <p style="margin-top: 35px; color: #64748b; font-size: 14px;">We are committed to providing a safe, reliable, and seamless experience for all your water delivery needs.</p>
                    
                    <div style="margin-top: 40px; border-top: 2px solid #f1f5f9; padding-top: 30px;">
                        <p style="margin: 0; color: #94a3b8; font-size: 13px; font-weight: 700; text-transform: uppercase;">Stay hydrated,</p>
                        <p style="margin: 5px 0; color: #1d4ed8; font-size: 22px; font-weight: 900; letter-spacing: -0.5px;">Team Difwa</p>
                        <p style="margin: 10px 0 0;"><a href="mailto:difwaservices@gmail.com" style="color: #3b82f6; text-decoration: none; font-weight: 500; font-size: 14px;">difwaservices@gmail.com</a></p>
                    </div>
                </div>

                <!-- Subtle Footer -->
                <div style="background-color: #f8fafc; padding: 20px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #f1f5f9;">
                    © 2026 Difwa Water Services. All rights reserved.
                </div>
            </div>
        `
    };

    try {
        return await sendEmail({ to: mailOptions.to, subject: mailOptions.subject, html: mailOptions.html });
    } catch (error) {
        console.error("Error sending email update notification:", error);
        return false;
    }
};

export const sendCustomerCancellationAlertToAdmin = async ({ customerName, customerPhone, orderId, amount, orderStatus, reason, cancelledAt }) => {
    const adminUrl = "https://difwa-admin-vendor-web.vercel.app/admin/disputes";
    const timestamp = new Date(cancelledAt || Date.now()).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" });
    try {
        return await sendEmail({
            to: ADMIN_ALERT_EMAIL,
            subject: `🚨 Order Cancelled by Customer — ${orderId}`,
            html: `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/></head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:30px 0;">
    <tr><td align="center">
      <table width="620" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#b91c1c,#7f1d1d);padding:32px 36px;text-align:center;">
            <p style="margin:0;color:#fca5a5;font-size:13px;letter-spacing:2px;text-transform:uppercase;">Difwa — Order Alert</p>
            <h1 style="margin:8px 0 0;color:#fff;font-size:26px;font-weight:700;">🚨 Customer Cancelled Order</h1>
            <p style="margin:8px 0 0;color:#fecaca;font-size:14px;">A customer has cancelled an order. Review and process refund if applicable.</p>
          </td>
        </tr>
        <tr><td style="padding:32px 36px;">
          <table width="100%" cellpadding="6" cellspacing="0" style="margin-bottom:24px;border-radius:10px;overflow:hidden;border:1px solid #fee2e2;">
            <tr style="background:#fef2f2;">
              <td colspan="2" style="padding:12px 16px;font-size:11px;font-weight:700;color:#b91c1c;letter-spacing:2px;text-transform:uppercase;">👤 Customer Details</td>
            </tr>
            <tr><td style="padding:10px 16px;font-size:13px;color:#6b7280;font-weight:600;width:35%;">Name</td><td style="font-size:14px;color:#111827;font-weight:600;">${customerName || "N/A"}</td></tr>
            <tr style="background:#fef9f9;"><td style="padding:10px 16px;font-size:13px;color:#6b7280;font-weight:600;">Phone</td><td style="font-size:14px;color:#111827;"><a href="tel:${customerPhone}" style="color:#1d4ed8;text-decoration:none;font-weight:600;">${customerPhone || "N/A"}</a></td></tr>
          </table>
          <table width="100%" cellpadding="6" cellspacing="0" style="margin-bottom:24px;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb;">
            <tr style="background:#f8fafc;">
              <td colspan="2" style="padding:12px 16px;font-size:11px;font-weight:700;color:#374151;letter-spacing:2px;text-transform:uppercase;">📦 Order Details</td>
            </tr>
            <tr><td style="padding:10px 16px;font-size:13px;color:#6b7280;font-weight:600;width:35%;">Order ID</td><td style="font-size:14px;color:#111827;font-family:monospace;font-weight:700;">${orderId}</td></tr>
            <tr style="background:#f8fafc;"><td style="padding:10px 16px;font-size:13px;color:#6b7280;font-weight:600;">Amount</td><td style="font-size:16px;color:#059669;font-weight:700;">₹${amount}</td></tr>
            <tr><td style="padding:10px 16px;font-size:13px;color:#6b7280;font-weight:600;">Status at Cancel</td><td><span style="display:inline-block;background:#fee2e2;color:#b91c1c;font-size:12px;font-weight:700;padding:4px 10px;border-radius:20px;">${orderStatus}</span></td></tr>
            <tr style="background:#f8fafc;"><td style="padding:10px 16px;font-size:13px;color:#6b7280;font-weight:600;">Cancelled At</td><td style="font-size:13px;color:#374151;">${timestamp} IST</td></tr>
          </table>
          <div style="background:#fffbeb;border-left:4px solid #f59e0b;border-radius:8px;padding:16px 20px;margin-bottom:24px;">
            <p style="margin:0 0 6px;font-size:12px;color:#92400e;font-weight:700;text-transform:uppercase;letter-spacing:1px;">📝 Cancellation Reason</p>
            <p style="margin:0;font-size:14px;color:#78350f;line-height:1.6;">"${reason || "No reason provided"}"</p>
          </div>
          <div style="text-align:center;margin-top:8px;">
            <a href="${adminUrl}" style="display:inline-block;background:#b91c1c;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 28px;border-radius:10px;">View Disputes & Process Refund</a>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;border-top:1px solid #e8eaf6;padding:18px 36px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9e9e9e;">Automated alert from <strong>Difwa System</strong>. Do not reply directly.</p>
          <p style="margin:6px 0 0;font-size:13px;color:#1a73e8;font-weight:600;">— Difwa Notification System 💧</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
        });
    } catch (error) {
        console.error("Error sending customer cancellation alert email:", error);
        return false;
    }
};

export const sendCustomerRefundApprovedEmail = async ({ email, customerName, orderId, refundAmount }) => {
    try {
        return await sendEmail({
            to: email,
            subject: `✅ Refund of ₹${refundAmount} Approved — Order ${orderId}`,
            html: `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/></head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:30px 0;">
    <tr><td align="center">
      <table width="620" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#059669,#065f46);padding:32px 36px;text-align:center;">
            <p style="margin:0;color:#a7f3d0;font-size:13px;letter-spacing:2px;text-transform:uppercase;">Difwa — Refund Confirmed</p>
            <h1 style="margin:8px 0 0;color:#fff;font-size:26px;font-weight:700;">💸 Refund Approved!</h1>
            <p style="margin:8px 0 0;color:#d1fae5;font-size:14px;">Your refund has been approved and added to your Difwa wallet.</p>
          </td>
        </tr>
        <tr><td style="padding:32px 36px;">
          <p style="font-size:16px;color:#374151;">Hi <strong>${customerName || "there"}</strong>,</p>
          <p style="font-size:15px;color:#374151;line-height:1.7;">Great news! Your refund for the cancelled order <strong>${orderId}</strong> has been reviewed and approved by our team.</p>
          <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:24px;margin:24px 0;text-align:center;">
            <p style="margin:0;color:#065f46;font-size:14px;font-weight:600;">Refund Amount</p>
            <p style="margin:8px 0 0;color:#059669;font-size:2.5rem;font-weight:800;">₹${refundAmount}</p>
            <p style="margin:8px 0 0;color:#047857;font-size:13px;">Added to your Difwa Wallet ✅</p>
          </div>
          <p style="font-size:14px;color:#6b7280;line-height:1.7;">You can use this balance for your next order. Thank you for your patience and for choosing Difwa!</p>
          <p style="margin-top:32px;font-size:15px;color:#374151;"><strong>— Team Difwa 💧</strong></p>
        </td></tr>
        <tr><td style="background:#f8fafc;border-top:1px solid #e8eaf6;padding:18px 36px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9e9e9e;">© 2026 Difwa Water Services. All rights reserved.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
        });
    } catch (error) {
        console.error("Error sending refund approved email:", error);
        return false;
    }
};