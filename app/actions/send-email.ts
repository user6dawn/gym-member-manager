'use server';

import { supabaseAdmin } from '@/lib/supabase/admin';

// Server actions are public POST endpoints, so this action never trusts
// caller-supplied content. It takes only the id of a member the public form
// just inserted, reads that row with the server-only client, and sends at most
// one notification per member.
const NOTIFY_WINDOW_MS = 10 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Best-effort replay guard for this server process. The registration window
// above bounds what a replay can do on hosts that run several instances.
const notifiedMemberIds = new Set<string>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendNewUserEmail(memberId: string): Promise<{ sent: boolean }> {
  if (typeof memberId !== 'string' || !UUID_PATTERN.test(memberId)) {
    return { sent: false };
  }
  if (notifiedMemberIds.has(memberId)) {
    return { sent: false };
  }

  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.error('Missing BREVO_API_KEY environment variable');
    throw new Error('Brevo API key is not configured');
  }

  const { data: member, error } = await supabaseAdmin
    .from('users')
    .select('name, phone, email, status, created_at')
    .eq('id', memberId)
    .maybeSingle();

  if (error) {
    console.error('Failed to load member for notification:', error);
    return { sent: false };
  }

  // Only new, still-inactive registrations trigger a notification.
  const createdAt = member ? new Date(member.created_at).getTime() : NaN;
  if (!member || member.status || !(Date.now() - createdAt < NOTIFY_WINDOW_MS)) {
    return { sent: false };
  }

  notifiedMemberIds.add(memberId);

  const userName = escapeHtml(member.name);
  const userPhone = member.phone ? escapeHtml(member.phone) : '';
  const userEmail = member.email ? escapeHtml(member.email) : '';
  const registeredAt = escapeHtml(new Date(member.created_at).toLocaleString());

  const emailContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; border-radius: 5px;">
      <div style="text-align: center; padding: 20px 0; background-color: #f8f9fa; margin-bottom: 20px;">
        <h1 style="color: #333; margin: 0;">New Member Registration</h1>
        <p style="color: #666; margin: 10px 0 0;">Bodyshake Fitness Center</p>
      </div>

      <div style="padding: 20px; background-color: #ffffff;">
        <p style="color: #444; font-size: 16px; line-height: 1.5;">
          A new member has registered at Bodyshake Fitness Center. Please find their details below:
        </p>

        <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
          <p style="margin: 10px 0;"><strong>Member Name:</strong> ${userName}</p>
          ${userPhone ? `<p style="margin: 10px 0;"><strong>Phone Number:</strong> ${userPhone}</p>` : ''}
          ${userEmail ? `<p style="margin: 10px 0;"><strong>Email Address:</strong> ${userEmail}</p>` : ''}
          <p style="margin: 10px 0;"><strong>Registration Date:</strong> ${registeredAt}</p>
        </div>

        <p style="color: #666; font-size: 14px; margin-top: 20px;">
          Please ensure to:
          <ul style="color: #666; font-size: 14px;">
            <li>Update the member's information in the system</li>
            <li>Schedule an orientation session if needed</li>
            <li>Provide necessary access credentials</li>
          </ul>
        </p>
      </div>

      <div style="text-align: center; padding: 20px; background-color: #f8f9fa; margin-top: 20px; font-size: 12px; color: #666;">
        <p>This is an automated message from Bodyshake Fitness Center Management System</p>
        <p>Registration Time: ${registeredAt}</p>
      </div>
    </div>
  `;

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender: {
          name: 'Bodyshake Fitness Center management',
          email: 'bodyshakefitnesscenter@gmail.com'
        },
        to: [{
          email: 'bodyshakefitnesscenter@gmail.com',
          name: 'Gym Admin'
        }],
        subject: 'New User Registration Alert',
        htmlContent: emailContent
      })
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const message: string = typeof errorData?.message === 'string' ? errorData.message : '';
      if (errorData?.code === 'unauthorized' && message.includes('unrecognised IP address')) {
        const ip = message.match(/(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]*:[0-9a-f:]+/i)?.[0];
        throw new Error(
          `Unauthorized IP address${ip ? ` ${ip}` : ''}. Add it to your Brevo authorized IPs at https://app.brevo.com/security/authorised_ips`
        );
      }
      throw new Error(`Brevo API error: ${response.status} - ${JSON.stringify(errorData)}`);
    }

    await response.json().catch(() => null);
    return { sent: true };
  } catch (error) {
    // Allow a retry if the send itself failed.
    notifiedMemberIds.delete(memberId);
    console.error('Email sending error:', error);
    throw error;
  }
}
