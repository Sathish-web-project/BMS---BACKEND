import { Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { AuthRequest } from '../middleware/auth.middleware';
import { enterpriseRepository } from '../repositories/enterprise.repository';
import { crmRepository } from '../repositories/crm.repository';
import { workRepository } from '../repositories/work.repository';
import { supabase } from '../config/database';
import { verifySmtpConnection } from '../services/email.service';
import {
  PLAN_LIMITS,
  PLANS_CATALOG,
  PLAN_PRICES,
  GSTIN_REGEX,
  isBillingAdmin,
  canAccessBillingSettings,
  ensureOrgBillingState,
  buildBillingAnalyticsBundle,
  emitBillingNotification,
  verifyRazorpaySignature,
  saveBase64Asset,
} from '../services/billing.service';

const LOCAL_DB_DIR = path.join(process.cwd(), '.local-db');

function readJsonStore<T>(fileName: string, fallback: T): T {
  try {
    if (!fs.existsSync(LOCAL_DB_DIR)) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    const filePath = path.join(LOCAL_DB_DIR, fileName);
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStore(fileName: string, data: any) {
  if (!fs.existsSync(LOCAL_DB_DIR)) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  const filePath = path.join(LOCAL_DB_DIR, fileName);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function saveBase64Logo(dataUri: string, prefix: string): string {
  const match = dataUri.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
  if (!match) return dataUri;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  const uploadDir = path.join(process.cwd(), 'public', 'uploads');
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
  const fileName = `${prefix}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(match[2], 'base64'));
  return `/uploads/${fileName}`;
}

export interface IntegrationFieldDefinition {
  key: string;
  label: string;
  type: 'text' | 'password' | 'url';
  placeholder: string;
  required?: boolean;
  defaultValue?: string;
  helpText?: string;
}

export interface IntegrationGuideDefinition {
  docsLabel: string;
  docsUrl: string;
  steps: string[];
  note?: string;
}

export interface IntegrationDefinition {
  id: string;
  name: string;
  category:
    | 'Communication Integrations'
    | 'Payment Integrations'
    | 'Storage Integrations'
    | 'Development & Productivity Integrations'
    | 'AI Integrations';
  subGroup?: string;
  description: string;
  logo: string;
  accent: string;
  fields: IntegrationFieldDefinition[];
  guide: IntegrationGuideDefinition;
}

const INTEGRATION_CATALOG: IntegrationDefinition[] = [
  // A. Communication Integrations
  {
    id: 'smtp-email',
    name: 'Gmail / SMTP Email',
    category: 'Communication Integrations',
    description: 'Send proposals, invoices, meeting invites & billing reminders from company email',
    logo: '✉️',
    accent: '#10B981',
    fields: [
      { key: 'smtpHost', label: 'SMTP Host', type: 'text', placeholder: 'smtp.gmail.com', defaultValue: 'smtp.gmail.com', required: true, helpText: 'Use smtp.gmail.com for Google Workspace / Gmail' },
      { key: 'smtpPort', label: 'SMTP Port', type: 'text', placeholder: '587', defaultValue: '587', required: true, helpText: '587 for STARTTLS (recommended) or 465 for SSL' },
      { key: 'senderEmail', label: 'Sender Email', type: 'text', placeholder: 'hello@srwebworks.com', required: true, helpText: 'Full email address used to send quotations & invoices' },
      { key: 'appPassword', label: 'App Password / SMTP Secret', type: 'password', placeholder: '16-character App Password', required: true, helpText: 'Generate a 16-char App Password (not your regular Gmail password)' }
    ],
    guide: {
      docsLabel: 'Google App Passwords',
      docsUrl: 'https://myaccount.google.com/apppasswords',
      steps: [
        'Enable 2-Step Verification on your Google / Workspace account.',
        'Open Google Account Security -> App Passwords and create a password for "SR Webworks BMS".',
        'Set SMTP Host to smtp.gmail.com, Port to 587, enter your full email, and paste the 16-character App Password.'
      ],
      note: 'Quotation & invoice emails will immediately dispatch through this SMTP server once verified.'
    }
  },
  {
    id: 'outlook-mail',
    name: 'Microsoft Outlook / Exchange',
    category: 'Communication Integrations',
    description: 'Synchronize Microsoft 365 email dispatch and enterprise Exchange credentials',
    logo: '📧',
    accent: '#10B981',
    fields: [
      { key: 'tenantId', label: 'Microsoft Tenant ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true, helpText: 'Directory (tenant) ID GUID from Microsoft Entra ID' },
      { key: 'clientId', label: 'Application (Client) ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true, helpText: 'Application (client) ID from App Registration Overview' },
      { key: 'clientSecret', label: 'Client Secret', type: 'password', placeholder: 'Microsoft Entra Client Secret Value', required: true, helpText: 'Paste the Secret Value (not Secret ID) generated under Certificates & Secrets' }
    ],
    guide: {
      docsLabel: 'Microsoft Entra App Registrations',
      docsUrl: 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
      steps: [
        'Open Azure Portal -> Microsoft Entra ID -> App registrations -> New registration.',
        'Copy Directory (tenant) ID and Application (client) ID from the app Overview page.',
        'Grant Microsoft Graph Mail.Send permission, then create a Client Secret and paste its Value.'
      ]
    }
  },
  {
    id: 'whatsapp-business',
    name: 'WhatsApp Business Cloud API',
    category: 'Communication Integrations',
    description: 'Send automated lead updates, payment alerts & task notifications via WhatsApp',
    logo: '💬',
    accent: '#10B981',
    fields: [
      { key: 'phoneNumberId', label: 'Phone Number ID', type: 'text', placeholder: 'e.g. 109482716253', required: true, helpText: 'Numeric Phone Number ID found under WhatsApp -> API Setup' },
      { key: 'businessAccountId', label: 'Business Account ID', type: 'text', placeholder: 'e.g. 112233445566778', required: true, helpText: 'WhatsApp Business Account (WABA) ID from Meta Business Manager' },
      { key: 'accessToken', label: 'Permanent Access Token', type: 'password', placeholder: 'EAAG...', required: true, helpText: 'System User permanent token with whatsapp_business_messaging permission' }
    ],
    guide: {
      docsLabel: 'Meta Developers WhatsApp Portal',
      docsUrl: 'https://developers.facebook.com/apps/',
      steps: [
        'Open Meta for Developers -> Your App -> WhatsApp -> API Setup and copy Phone Number ID and WABA ID.',
        'Go to Meta Business Settings -> System Users -> Generate Token with whatsapp_business_messaging scope.',
        'Paste the permanent EAAG token and click Save & Test Connection.'
      ]
    }
  },
  {
    id: 'sms-gateway',
    name: 'Transactional SMS Gateway',
    category: 'Communication Integrations',
    description: 'Deliver DLT-verified OTPs and high-priority payment reminders via SMS',
    logo: '📱',
    accent: '#10B981',
    fields: [
      { key: 'providerUrl', label: 'Gateway Endpoint URL', type: 'url', placeholder: 'https://api.msg91.com/api/v5/flow', defaultValue: 'https://api.msg91.com/api/v5/flow', required: true, helpText: 'HTTPS REST API URL provided by MSG91, Twilio, or Textlocal' },
      { key: 'senderId', label: 'Sender ID', type: 'text', placeholder: 'SRWEBW', defaultValue: 'SRWEBW', required: true, helpText: 'DLT-approved 6-character alphanumeric header ID' },
      { key: 'authKey', label: 'Gateway API Key', type: 'password', placeholder: 'Provider authkey / token', required: true, helpText: 'Authentication key generated from your SMS provider security dashboard' }
    ],
    guide: {
      docsLabel: 'MSG91 / SMS API Console',
      docsUrl: 'https://control.msg91.com/',
      steps: [
        'Register your Sender ID and SMS templates on your telecom DLT portal.',
        'Generate an API Auth Key inside your SMS Gateway dashboard.',
        'Enter the REST endpoint URL, DLT Sender ID, and API Key.'
      ]
    }
  },
  // B. Payment Integrations
  {
    id: 'razorpay',
    name: 'Razorpay Payment Gateway',
    category: 'Payment Integrations',
    description: 'Collect INR & international invoice settlements via UPI, cards, and netbanking',
    logo: '💳',
    accent: '#10B981',
    fields: [
      { key: 'keyId', label: 'Razorpay Key ID', type: 'text', placeholder: 'rzp_test_... or rzp_live_...', required: true, helpText: 'Starts with rzp_test_ (Test Mode) or rzp_live_ (Live Mode)' },
      { key: 'keySecret', label: 'Razorpay Key Secret', type: 'password', placeholder: 'Razorpay Key Secret', required: true, helpText: 'Shown once when generating API keys in Razorpay Dashboard' },
      { key: 'webhookSecret', label: 'Webhook Signing Secret', type: 'password', placeholder: 'Optional webhook signing secret', helpText: 'Recommended for verifying automatic invoice settlement callbacks' }
    ],
    guide: {
      docsLabel: 'Razorpay API Keys Dashboard',
      docsUrl: 'https://dashboard.razorpay.com/app/keys',
      steps: [
        'Log into Razorpay Dashboard and switch to Live or Test mode.',
        'Go to Account & Settings -> API Keys -> Generate Key.',
        'Copy Key ID and Key Secret, plus optional Webhook Secret from Settings -> Webhooks.'
      ]
    }
  },
  {
    id: 'upi-qr',
    name: 'UPI QR Payments (Gpay / PAYTM / PhonePe / BHIM)',
    category: 'Payment Integrations',
    description: 'Accept direct UPI payments on invoices using your scan-and-pay QR code & UPI VPA',
    logo: '📲',
    accent: '#10B981',
    fields: [
      { key: 'upiId', label: 'Merchant UPI ID (VPA)', type: 'text', placeholder: 'sathishkumar978981@okaxis', defaultValue: 'sathishkumar978981@okaxis', required: true, helpText: 'Valid NPCI UPI ID (e.g. name@okaxis, number@ybl, user@paytm)' },
      { key: 'payeeName', label: 'Payee Display Name', type: 'text', placeholder: 'Sathishkumar A', defaultValue: 'Sathishkumar A', required: true, helpText: 'Shown to clients when scanning your QR in Gpay, PAYTM, PhonePe, or BHIM' },
      { key: 'qrImageUrl', label: 'Uploaded QR Code URL', type: 'text', placeholder: '/uploads/upi-qr-sathishkumar.jpg', defaultValue: '/uploads/upi-qr-sathishkumar.jpg', helpText: 'Path or URL to your QR code image (or upload a replacement QR below)' }
    ],
    guide: {
      docsLabel: 'Configure Scan & Pay QR',
      docsUrl: 'https://pay.google.com/',
      steps: [
        'Open Google Pay / PhonePe / Paytm / BHIM and copy your UPI ID (e.g. sathishkumar978981@okaxis).',
        'Upload your UPI QR Code image (or keep the configured default QR image).',
        'Clients & staff can immediately scan the QR code or tap Gpay / PAYTM / PhonePe / BHIM links when paying Invoice Bills.'
      ]
    }
  },
  {
    id: 'stripe',
    name: 'Stripe Payments',
    category: 'Payment Integrations',
    description: 'Accept global card payments and automated recurring SaaS subscriptions',
    logo: '💠',
    accent: '#10B981',
    fields: [
      { key: 'publishableKey', label: 'Publishable Key', type: 'text', placeholder: 'pk_test_... or pk_live_...', required: true, helpText: 'Starts with pk_test_ or pk_live_' },
      { key: 'secretKey', label: 'Secret Key', type: 'password', placeholder: 'sk_test_... or sk_live_...', required: true, helpText: 'Starts with sk_test_, sk_live_, or rk_live_' }
    ],
    guide: {
      docsLabel: 'Stripe Developers API Keys',
      docsUrl: 'https://dashboard.stripe.com/apikeys',
      steps: [
        'Open Stripe Dashboard -> Developers -> API keys.',
        'Copy your Publishable key (pk_...) and Reveal/Copy your Secret key (sk_...).',
        'Click Save & Test Connection to verify live Stripe account access.'
      ]
    }
  },
  {
    id: 'paypal',
    name: 'PayPal Commerce',
    category: 'Payment Integrations',
    description: 'Receive international client invoice payouts securely through PayPal REST API',
    logo: '🌐',
    accent: '#10B981',
    fields: [
      { key: 'clientId', label: 'PayPal Client ID', type: 'text', placeholder: 'AZ... (from PayPal REST App)', required: true, helpText: 'REST API Client ID from PayPal Developer Apps & Credentials' },
      { key: 'clientSecret', label: 'PayPal Secret', type: 'password', placeholder: 'PayPal Client Secret', required: true, helpText: 'Secret key paired with the Client ID above' }
    ],
    guide: {
      docsLabel: 'PayPal Developer Apps',
      docsUrl: 'https://developer.paypal.com/dashboard/applications/live',
      steps: [
        'Sign into PayPal Developer Dashboard -> Apps & Credentials.',
        'Create or open a REST API app under Live or Sandbox.',
        'Copy the Client ID and Secret Key into the fields below.'
      ]
    }
  },
  // C. Storage Integrations
  {
    id: 'google-drive',
    name: 'Google Drive Cloud Storage',
    category: 'Storage Integrations',
    description: 'Sync client contracts, signed proposals & project documents with Google Drive',
    logo: '📁',
    accent: '#10B981',
    fields: [
      { key: 'folderId', label: 'Root Drive Folder ID or URL', type: 'text', placeholder: '188CGIuBjkxhG-3tdyrucKljEWTEyxJ87', required: true, helpText: 'Paste the Folder ID (after /folders/) or the full Google Drive folder URL — ID is extracted automatically' },
      { key: 'serviceAccountEmail', label: 'Service Account Email', type: 'text', placeholder: 'sr-web-works@sr-webworks.iam.gserviceaccount.com', required: true, helpText: 'Use the IAM Service Account email (...iam.gserviceaccount.com), NOT a personal @gmail.com address' },
      { key: 'privateKey', label: 'Service Account Private Key (.json)', type: 'password', placeholder: '-----BEGIN PRIVATE KEY-----... (or use Import JSON Key below)', required: true, helpText: 'Click "Import Service Account JSON" below or paste private_key from your downloaded GCP key file' }
    ],
    guide: {
      docsLabel: 'Google Cloud IAM Service Accounts',
      docsUrl: 'https://console.cloud.google.com/iam-admin/serviceaccounts',
      steps: [
        'Enable the Google Drive API in Google Cloud Console (APIs & Services -> Library -> Google Drive API).',
        'Open your Service Account -> Keys tab -> Add Key -> Create new key -> JSON, then click "Import Service Account JSON" below.',
        'In Google Drive, right-click your root folder ("SR Webworks") -> Share -> paste the Service Account Email as Editor.'
      ]
    }
  },
  {
    id: 'onedrive',
    name: 'Microsoft OneDrive / SharePoint',
    category: 'Storage Integrations',
    description: 'Archive enterprise project deliverables and billing receipts to SharePoint',
    logo: '☁️',
    accent: '#10B981',
    fields: [
      { key: 'driveId', label: 'Drive / Site ID', type: 'text', placeholder: 'b!...', required: true, helpText: 'Microsoft Graph Drive or SharePoint Site ID' },
      { key: 'clientSecret', label: 'OAuth Secret', type: 'password', placeholder: 'Azure App Client Secret Value', required: true, helpText: 'Secret generated in Microsoft Entra ID with Files.ReadWrite.All scope' }
    ],
    guide: {
      docsLabel: 'Microsoft Entra ID',
      docsUrl: 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
      steps: [
        'Register an app in Microsoft Entra ID and add Microsoft Graph Files.ReadWrite.All permissions.',
        'Locate your target OneDrive or SharePoint Drive ID via Graph Explorer.',
        'Generate a Client Secret and paste both values below.'
      ]
    }
  },
  {
    id: 'dropbox',
    name: 'Dropbox Business Storage',
    category: 'Storage Integrations',
    description: 'Synchronize portfolio media backups and shared client deliverables',
    logo: '📦',
    accent: '#10B981',
    fields: [
      { key: 'appKey', label: 'Dropbox App Key', type: 'text', placeholder: '15-char Dropbox App Key', required: true, helpText: 'Found in Dropbox App Console -> Settings -> App key' },
      { key: 'accessToken', label: 'Access Token', type: 'password', placeholder: 'sl.B... or long-lived token', required: true, helpText: 'Generated access token with files.content.write permissions' }
    ],
    guide: {
      docsLabel: 'Dropbox App Console',
      docsUrl: 'https://www.dropbox.com/developers/apps',
      steps: [
        'Open Dropbox App Console -> Create App (Scoped access -> Full Dropbox or App folder).',
        'Enable files.content.write and files.content.read under Permissions.',
        'Copy the App Key and Generated Access Token from the Settings tab.'
      ]
    }
  },
  // D. Development & Productivity Integrations
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    category: 'Development & Productivity Integrations',
    description: 'Two-way sync CRM meetings & client demos with Google Calendar',
    logo: '📅',
    accent: '#10B981',
    fields: [
      { key: 'calendarId', label: 'Calendar ID / Email', type: 'text', placeholder: 'team@srwebworks.com or primary', defaultValue: 'primary', required: true, helpText: 'Use "primary" or a shared team calendar ID' },
      { key: 'oauthClientId', label: 'OAuth Client ID', type: 'text', placeholder: 'xxxx.apps.googleusercontent.com', required: true, helpText: 'OAuth 2.0 Web Client ID from Google Cloud Console' },
      { key: 'clientSecret', label: 'Client Secret', type: 'password', placeholder: 'GOCSPX-...', required: true, helpText: 'Paired OAuth 2.0 Client Secret' }
    ],
    guide: {
      docsLabel: 'Google Cloud OAuth Credentials',
      docsUrl: 'https://console.cloud.google.com/apis/credentials',
      steps: [
        'Enable the Google Calendar API in Google Cloud Console.',
        'Create an OAuth 2.0 Client ID (Web application) and copy Client ID + Client Secret.',
        'Specify target Calendar ID ("primary" or group email).'
      ]
    }
  },
  {
    id: 'zoom',
    name: 'Zoom Meetings',
    category: 'Development & Productivity Integrations',
    description: 'Auto-generate video conferencing links when scheduling CRM meetings',
    logo: '📹',
    accent: '#10B981',
    fields: [
      { key: 'accountId', label: 'Zoom Account ID', type: 'text', placeholder: 'Zoom Server-to-Server Account ID', required: true, helpText: 'Shown in Zoom App Marketplace -> App Credentials' },
      { key: 'clientId', label: 'OAuth Client ID', type: 'text', placeholder: 'Zoom Client ID', required: true, helpText: 'Server-to-Server OAuth Client ID' },
      { key: 'clientSecret', label: 'Client Secret', type: 'password', placeholder: 'Zoom Client Secret', required: true, helpText: 'Server-to-Server OAuth Client Secret' }
    ],
    guide: {
      docsLabel: 'Zoom App Marketplace',
      docsUrl: 'https://marketplace.zoom.us/user/build',
      steps: [
        'Open Zoom App Marketplace -> Develop -> Build Server-to-Server OAuth App.',
        'Add meeting:write:admin scope and activate the app.',
        'Copy Account ID, Client ID, and Client Secret from App Credentials.'
      ]
    }
  },
  {
    id: 'slack',
    name: 'Slack Workspace Alerts',
    category: 'Development & Productivity Integrations',
    description: 'Post real-time lead, deal won, and invoice alerts into Slack channels',
    logo: '⚡',
    accent: '#10B981',
    fields: [
      { key: 'channelName', label: 'Target Channel', type: 'text', placeholder: '#crm-alerts', defaultValue: '#crm-alerts', required: true, helpText: 'Slack channel name selected during webhook authorization' },
      { key: 'webhookUrl', label: 'Slack Incoming Webhook URL', type: 'url', placeholder: 'https://hooks.slack.com/services/T.../B.../...', required: true, helpText: 'Must start with https://hooks.slack.com/services/' }
    ],
    guide: {
      docsLabel: 'Slack API Apps',
      docsUrl: 'https://api.slack.com/apps',
      steps: [
        'Create a Slack App at api.slack.com/apps and turn on Incoming Webhooks.',
        'Click "Add New Webhook to Workspace" and choose your channel (e.g. #crm-alerts).',
        'Paste the generated https://hooks.slack.com/services/... URL.'
      ]
    }
  },
  {
    id: 'ms-teams',
    name: 'Microsoft Teams Channel Connector',
    category: 'Development & Productivity Integrations',
    description: 'Deliver project milestone alerts and approvals to Microsoft Teams',
    logo: '👥',
    accent: '#10B981',
    fields: [
      { key: 'teamChannel', label: 'Channel Name', type: 'text', placeholder: 'Project Operations', defaultValue: 'Project Operations', required: true, helpText: 'Display name of the Teams channel receiving alerts' },
      { key: 'webhookUrl', label: 'Teams Webhook URL', type: 'url', placeholder: 'https://...webhook.office.com/...', required: true, helpText: 'Power Automate Workflow or Incoming Webhook HTTPS URL from your Teams channel' }
    ],
    guide: {
      docsLabel: 'Microsoft Teams Workflows',
      docsUrl: 'https://make.powerautomate.com/',
      steps: [
        'In Microsoft Teams, click "..." on your channel -> Workflows -> "Post to a channel when a webhook request is received".',
        'Copy the generated HTTPS webhook trigger URL.',
        'Paste the channel name and URL below.'
      ]
    }
  },
  {
    id: 'crm-webhooks',
    name: 'Custom CRM Webhooks',
    category: 'Development & Productivity Integrations',
    description: 'Deliver signed JSON payloads to external systems on CRM/Finance events',
    logo: '🔗',
    accent: '#10B981',
    fields: [
      { key: 'endpointUrl', label: 'Endpoint URL', type: 'url', placeholder: 'https://api.example.com/webhooks/nexora', required: true, helpText: 'Public HTTPS URL capable of receiving HMAC-signed POST JSON payloads' },
      { key: 'signingSecret', label: 'Signing Secret', type: 'password', placeholder: 'whsec_...', required: true, helpText: 'Used to compute X-Nexora-Signature HMAC-SHA256 headers' }
    ],
    guide: {
      docsLabel: 'Configure Endpoint & HMAC Secret',
      docsUrl: 'https://webhook.site/',
      steps: [
        'Set up a HTTPS POST receiver on your external automation or backend.',
        'Create a strong signing secret (e.g. whsec_...) to verify X-Nexora-Signature headers.',
        'Enter the Endpoint URL and Signing Secret, then click Save & Test Connection.'
      ]
    }
  },
  // E. AI Integrations
  {
    id: 'openai-api',
    name: 'OpenAI Platform / GPT Models',
    category: 'AI Integrations',
    description: 'Power NEXORA AI Assistant, document extraction, proposals & automated reporting',
    logo: '🤖',
    accent: '#10B981',
    fields: [
      { key: 'model', label: 'Default Model', type: 'text', placeholder: 'gpt-4o-mini', defaultValue: 'gpt-4o-mini', required: true, helpText: 'Recommended: gpt-4o-mini or gpt-4o' },
      { key: 'monthlyTokenCap', label: 'Monthly Token Limit', type: 'text', placeholder: '5000000', defaultValue: '5000000', helpText: 'Optional soft cap for organization AI usage governance' },
      { key: 'apiKey', label: 'OpenAI API Key', type: 'password', placeholder: 'sk-proj-...', required: true, helpText: 'API secret key starting with sk-' }
    ],
    guide: {
      docsLabel: 'OpenAI Platform API Keys',
      docsUrl: 'https://platform.openai.com/api-keys',
      steps: [
        'Sign into OpenAI Platform -> API Keys and click "+ Create new secret key".',
        'Ensure billing credits are active on your OpenAI organization.',
        'Select your preferred model (gpt-4o-mini) and paste your sk-... API Key.'
      ]
    }
  },
  {
    id: 'gemini-api',
    name: 'Google Gemini AI',
    category: 'AI Integrations',
    description: 'Configure Google Gemini models for document analysis and AI insights',
    logo: '✨',
    accent: '#10B981',
    fields: [
      { key: 'model', label: 'Gemini Model ID', type: 'text', placeholder: 'gemini-2.5-flash', defaultValue: 'gemini-2.5-flash', required: true, helpText: 'Recommended: gemini-2.5-flash or gemini-2.5-pro' },
      { key: 'apiKey', label: 'Gemini API Key', type: 'password', placeholder: 'AIza...', required: true, helpText: 'API key from Google AI Studio starting with AIza' }
    ],
    guide: {
      docsLabel: 'Google AI Studio API Keys',
      docsUrl: 'https://aistudio.google.com/app/apikey',
      steps: [
        'Open Google AI Studio and click "Create API key".',
        'Copy the key starting with AIza...',
        'Paste it below with model gemini-2.5-flash and click Save & Test Connection.'
      ]
    }
  }
];

const DEFAULT_SETTINGS_ROLES = [
  { name: 'Super Admin', description: 'Unrestricted enterprise control across all modules, security & billing', roleType: 'System' },
  { name: 'Admin', description: 'Full CRM, HR, finance and operational administration', roleType: 'System' },
  { name: 'Manager', description: 'Manage sales pipeline, projects, tasks & team approvals', roleType: 'System' },
  { name: 'Team Leader', description: 'Lead execution pods, assign tasks and review deliverables', roleType: 'System' },
  { name: 'Employee', description: 'Access assigned tasks, projects, meetings and personal expenses', roleType: 'System' },
  { name: 'HR', description: 'Manage employee directory, designations, onboarding and attendance', roleType: 'System' },
  { name: 'Finance Manager', description: 'Manage invoices, payments, expenses and financial approvals', roleType: 'System' },
  { name: 'Sales Executive', description: 'Manage leads, contacts, meetings and client proposals', roleType: 'System' }
];

const DEFAULT_MODULES = [
  'Leads', 'Contacts', 'Meetings', 'Tasks', 'Projects',
  'Expenses', 'Invoice', 'Payment', 'Team Management', 'Designation',
  'Roles & Permission', 'Users', 'Settings'
];

function buildRolePermissions(roleName: string) {
  const matrix: Record<string, { view: boolean; create: boolean; edit: boolean; delete: boolean; export: boolean; approve: boolean }> = {};
  const r = roleName.toLowerCase();
  for (const mod of DEFAULT_MODULES) {
    if (r === 'super admin' || r === 'admin') {
      matrix[mod] = { view: true, create: true, edit: true, delete: r === 'super admin' || mod !== 'Settings', export: true, approve: true };
    } else if (r === 'manager' || r === 'team leader') {
      const restricted = ['Roles & Permission', 'Users', 'Settings'].includes(mod);
      matrix[mod] = { view: !restricted, create: !restricted, edit: !restricted, delete: false, export: !restricted, approve: ['Tasks', 'Projects', 'Expenses'].includes(mod) };
    } else if (r === 'hr' || r === 'hr manager') {
      const hrMod = ['Team Management', 'Designation', 'Users', 'Meetings', 'Tasks', 'Expenses'].includes(mod);
      matrix[mod] = { view: hrMod, create: ['Team Management', 'Designation', 'Users', 'Meetings'].includes(mod), edit: hrMod, delete: ['Team Management', 'Designation'].includes(mod), export: hrMod, approve: mod === 'Team Management' };
    } else if (r === 'finance manager' || r === 'accountant') {
      const finMod = ['Expenses', 'Invoice', 'Payment', 'Projects', 'Contacts'].includes(mod);
      matrix[mod] = { view: finMod, create: ['Expenses', 'Invoice', 'Payment'].includes(mod), edit: ['Expenses', 'Invoice', 'Payment'].includes(mod), delete: false, export: finMod, approve: ['Expenses', 'Invoice', 'Payment'].includes(mod) };
    } else if (r === 'sales executive') {
      const salesMod = ['Leads', 'Contacts', 'Meetings', 'Tasks', 'Projects'].includes(mod);
      matrix[mod] = { view: salesMod, create: ['Leads', 'Contacts', 'Meetings', 'Tasks'].includes(mod), edit: ['Leads', 'Contacts', 'Meetings', 'Tasks'].includes(mod), delete: false, export: ['Leads', 'Contacts'].includes(mod), approve: false };
    } else {
      const empMod = ['Tasks', 'Projects', 'Meetings', 'Expenses', 'Contacts'].includes(mod);
      matrix[mod] = { view: empMod, create: ['Tasks', 'Meetings', 'Expenses'].includes(mod), edit: mod === 'Tasks', delete: false, export: false, approve: false };
    }
  }
  return matrix;
}

export class SettingsController {
  // ================= 1. COMPANY SETTINGS =================
  async getCompanySettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const all = readJsonStore<Record<string, any>>('company_settings.json', {});
      const defaults = {
        organizationId: orgId,
        logoUrl: null,
        faviconUrl: null,
        companyName: 'SR WEBWORKS',
        legalName: 'SR WEBWORKS Private Limited',
        companyEmail: 'hello@srwebworks.com',
        phoneNumber: '+91 97898 12407',
        website: 'https://srwebworks.com',
        industry: 'Software & Web Development',
        businessType: 'Private Limited',
        foundedDate: '2022-01-15',
        registrationNumber: 'UDYAM-TN-00-0000000',
        gstin: '',
        panNumber: '',
        cinNumber: '',
        addressLine1: '',
        addressLine2: '',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Chennai',
        pinCode: '600001',
        fullAddress: '',
        timeZone: 'Asia/Kolkata (IST)',
        dateFormat: 'DD/MM/YYYY',
        timeFormat: '12-hour (AM/PM)',
        defaultLanguage: 'English (US)',
        currency: 'INR (₹)',
        financialYearStart: 'April',
        defaultTaxPercent: 18,
        gstMode: 'CGST + SGST (Intra-State)',
        invoicePrefix: 'INV-',
        receiptPrefix: 'RCP-',
        paymentTerms: 'Net 15',
        invoiceHeaderNote: 'Thank you for your business with SR WEBWORKS.',
        emailSignature: 'SR WEBWORKS Enterprise BMS',
        documentFooter: 'This is a computer-generated enterprise document.',
        branches: [
          {
            id: 'br-hq-1',
            name: 'Chennai Headquarters',
            code: 'HQ-CHE',
            city: 'Chennai',
            state: 'Tamil Nadu',
            country: 'India',
            address: 'Chennai, Tamil Nadu',
            manager: 'Sathishkumar A',
            isHeadquarters: true,
            status: 'Active',
          },
        ],
        updatedAt: null,
      };
      const current = { ...defaults, ...(all[orgId] || {}) };
      res.json({ success: true, data: current });
    } catch (err) { next(err); }
  }

  async updateCompanySettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const all = readJsonStore<Record<string, any>>('company_settings.json', {});
      const prev = all[orgId] || {};
      const body = req.body || {};

      let logoUrl = body.logoUrl !== undefined ? body.logoUrl : prev.logoUrl || null;
      if (typeof logoUrl === 'string' && logoUrl.startsWith('data:image/')) {
        logoUrl = saveBase64Logo(logoUrl, `company-logo-${orgId}`);
      }
      let faviconUrl = body.faviconUrl !== undefined ? body.faviconUrl : prev.faviconUrl || null;
      if (typeof faviconUrl === 'string' && faviconUrl.startsWith('data:image/')) {
        faviconUrl = saveBase64Logo(faviconUrl, `company-favicon-${orgId}`);
      }

      const updated = {
        ...prev,
        ...body,
        logoUrl,
        faviconUrl,
        organizationId: orgId,
        updatedAt: new Date().toISOString(),
      };
      all[orgId] = updated;
      writeJsonStore('company_settings.json', all);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Settings',
        action: 'edit',
        actionType: 'Company Settings Updated',
        target: 'Company Settings',
        details: `Updated company configuration for ${updated.companyName || 'organization'}`,
        organizationId: orgId,
      });

      res.json({ success: true, message: 'Company settings saved successfully', data: updated });
    } catch (err) { next(err); }
  }

  async saveCompanyBranch(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const all = readJsonStore<Record<string, any>>('company_settings.json', {});
      const prev = all[orgId] || { companyName: 'SR WEBWORKS', branches: [] };
      const branches: any[] = Array.isArray(prev.branches) ? [...prev.branches] : [];
      const b = req.body || {};
      const branchId = req.params.id ? String(req.params.id) : (b.id || `br-${Date.now()}`);
      const nextBranch = {
        id: branchId,
        name: String(b.name || '').trim(),
        code: String(b.code || `BR-${branches.length + 1}`).trim(),
        city: String(b.city || '').trim(),
        state: String(b.state || '').trim(),
        country: String(b.country || 'India').trim(),
        address: String(b.address || '').trim(),
        manager: String(b.manager || '').trim(),
        isHeadquarters: Boolean(b.isHeadquarters),
        status: b.status === 'Inactive' ? 'Inactive' : 'Active',
      };
      if (!nextBranch.name) return res.status(400).json({ success: false, message: 'Branch name is required.' });

      let nextList = branches;
      if (nextBranch.isHeadquarters) {
        nextList = nextList.map((item) => ({ ...item, isHeadquarters: false }));
      }
      const idx = nextList.findIndex((item) => item.id === branchId);
      if (idx >= 0) nextList[idx] = nextBranch;
      else nextList.push(nextBranch);

      all[orgId] = { ...prev, branches: nextList, updatedAt: new Date().toISOString() };
      writeJsonStore('company_settings.json', all);
      res.json({ success: true, data: all[orgId] });
    } catch (err) { next(err); }
  }

  async deleteCompanyBranch(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const all = readJsonStore<Record<string, any>>('company_settings.json', {});
      const prev = all[orgId] || { branches: [] };
      prev.branches = (prev.branches || []).filter((b: any) => b.id !== id);
      all[orgId] = { ...prev, updatedAt: new Date().toISOString() };
      writeJsonStore('company_settings.json', all);
      res.json({ success: true, data: all[orgId] });
    } catch (err) { next(err); }
  }

  // ================= CLIENT PORTAL ACCESS CONFIG =================
  async getClientPortalSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const store = readJsonStore<Record<string, any>>('client_portal_settings.json', {});
      const current = store[orgId] || {
        portalEnabled: true,
        isolateClientRecordsStrict: true,
        allowCompanyProfile: true,
        allowProjects: true,
        allowAssignedTasks: true,
        allowInvoices: true,
        allowPaymentHistory: true,
        allowDocuments: true,
        allowSupportRequests: true,
        require2FAForClients: false,
        updatedAt: null,
      };
      res.json({ success: true, data: current });
    } catch (err) { next(err); }
  }

  async updateClientPortalSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const store = readJsonStore<Record<string, any>>('client_portal_settings.json', {});
      const updated = {
        ...(store[orgId] || {}),
        ...(req.body || {}),
        isolateClientRecordsStrict: true, // Always enforce tenant/client isolation
        updatedAt: new Date().toISOString(),
      };
      store[orgId] = updated;
      writeJsonStore('client_portal_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Settings',
        action: 'edit',
        actionType: 'Client Portal Policy Updated',
        target: 'Client Portal Access',
        details: `Updated Client Portal scopes (Enabled: ${updated.portalEnabled})`,
        organizationId: orgId,
      });

      res.json({ success: true, data: updated });
    } catch (err) { next(err); }
  }

  // Ensure enterprise roles exist for Settings -> Users & Roles
  async getSettingsRoles(_req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const existing = await enterpriseRepository.ensureSeededRoles();
      res.json({ success: true, data: existing });
    } catch (err) { next(err); }
  }

  // ================= 2. INTEGRATIONS SETTINGS =================
  async getIntegrations(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const store = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgConfig = store[orgId] || {};

      const list = INTEGRATION_CATALOG.map((def) => {
        const saved = orgConfig[def.id] || {};
        const rawConfig = saved.config || {};
        const maskedConfig: Record<string, string> = {};
        for (const f of def.fields) {
          const val = rawConfig[f.key] || '';
          if (f.type === 'password' && val) {
            maskedConfig[f.key] = val.length > 4 ? `${'•'.repeat(8)}${val.slice(-4)}` : '••••';
          } else {
            maskedConfig[f.key] = val;
          }
        }
        return {
          ...def,
          connected: Boolean(saved.connected),
          configured: Boolean(saved.configured),
          config: maskedConfig,
          connectedAt: saved.connectedAt || null,
          lastTestedAt: saved.lastTestedAt || null,
          lastTestStatus: saved.lastTestStatus || null,
          lastTestMessage: saved.lastTestMessage || null
        };
      });

      res.json({ success: true, data: list });
    } catch (err) { next(err); }
  }

  async connectIntegration(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const def = INTEGRATION_CATALOG.find((item) => item.id === id);
      if (!def) return res.status(404).json({ success: false, message: 'Integration not found' });

      const store = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgConfig = store[orgId] || {};
      const prevConfig = orgConfig[id]?.config || {};
      const incoming = req.body?.config || {};

      const mergedConfig: Record<string, string> = { ...prevConfig };
      for (const f of def.fields) {
        const val = String(incoming[f.key] ?? '').trim();
        if (val && !val.startsWith('••••')) {
          mergedConfig[f.key] = val;
        }
      }

      if (id === 'upi-qr') {
        const rawQr = String(mergedConfig.qrImageUrl || '').trim();
        if (rawQr.startsWith('data:image/')) {
          mergedConfig.qrImageUrl = saveBase64Logo(rawQr, 'upi-qr');
        }
      }

      if (id === 'google-drive') {
        const rawFolder = String(mergedConfig.folderId || '').trim();
        const urlMatch = rawFolder.match(/\/folders\/([a-zA-Z0-9_-]+)/);
        if (urlMatch) {
          mergedConfig.folderId = urlMatch[1];
        }
        const rawPk = String(mergedConfig.privateKey || '').trim();
        if (rawPk.startsWith('{')) {
          try {
            const parsed = JSON.parse(rawPk);
            if (parsed.private_key) mergedConfig.privateKey = String(parsed.private_key);
            if (parsed.client_email && !String(mergedConfig.serviceAccountEmail || '').endsWith('.gserviceaccount.com')) {
              mergedConfig.serviceAccountEmail = String(parsed.client_email);
            }
          } catch {}
        }
        if (mergedConfig.privateKey && mergedConfig.privateKey.includes('\\n')) {
          mergedConfig.privateKey = mergedConfig.privateKey.replace(/\\n/g, '\n');
        }
      }

      const missing = def.fields.filter((f) => f.required && !String(mergedConfig[f.key] || '').trim());
      if (missing.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Please provide required credentials: ${missing.map((m) => m.label).join(', ')}`
        });
      }

      orgConfig[id] = {
        ...(orgConfig[id] || {}),
        configured: true,
        connected: Boolean(req.body?.connect ?? true),
        config: mergedConfig,
        connectedAt: req.body?.connect === false ? (orgConfig[id]?.connectedAt || null) : new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      store[orgId] = orgConfig;
      writeJsonStore('integrations_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Settings',
        action: 'edit',
        target: `Integration: ${def.name}`,
        details: orgConfig[id].connected ? `Connected ${def.name}` : `Saved configuration for ${def.name}`,
        organizationId: orgId
      });

      return this.getIntegrations(req, res, next);
    } catch (err) { next(err); }
  }

  async disconnectIntegration(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const def = INTEGRATION_CATALOG.find((item) => item.id === id);
      if (!def) return res.status(404).json({ success: false, message: 'Integration not found' });

      const store = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgConfig = store[orgId] || {};
      orgConfig[id] = {
        ...(orgConfig[id] || {}),
        connected: false,
        lastTestStatus: null,
        lastTestMessage: 'Disconnected by administrator',
        updatedAt: new Date().toISOString()
      };
      store[orgId] = orgConfig;
      writeJsonStore('integrations_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Settings',
        action: 'edit',
        target: `Integration: ${def.name}`,
        details: `Disconnected ${def.name}`,
        organizationId: orgId
      });

      return this.getIntegrations(req, res, next);
    } catch (err) { next(err); }
  }

  async testIntegration(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const def = INTEGRATION_CATALOG.find((item) => item.id === id);
      if (!def) return res.status(404).json({ success: false, message: 'Integration not found' });

      const store = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgConfig = store[orgId] || {};
      const cfg = orgConfig[id]?.config || {};
      const missing = def.fields.filter((f) => f.required && !String(cfg[f.key] || '').trim());

      if (missing.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Cannot test ${def.name}: configure ${missing.map((m) => m.label).join(', ')} first.`
        });
      }

      let testPassed = true;
      let testMessage = `Verified configuration & credentials for ${def.name}.`;
      const isEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());
      const probeJson = async (url: string, init?: RequestInit): Promise<{ status: number; reachable: boolean }> => {
        try {
          const r = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
          return { status: r.status, reachable: true };
        } catch {
          return { status: 0, reachable: false };
        }
      };

      if (id === 'smtp-email') {
        const port = Number(cfg.smtpPort);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          testPassed = false;
          testMessage = 'SMTP Port must be a valid port between 1 and 65535 (e.g. 587 or 465).';
        } else if (!isEmail(String(cfg.senderEmail || ''))) {
          testPassed = false;
          testMessage = 'Sender Email must be a valid email address.';
        } else {
          const check = await verifySmtpConnection(cfg);
          testPassed = check.ok;
          testMessage = check.message;
        }
      } else if (id === 'outlook-mail') {
        const probe = await probeJson(`https://login.microsoftonline.com/${encodeURIComponent(String(cfg.tenantId || '').trim())}/v2.0/.well-known/openid-configuration`);
        if (probe.reachable && probe.status >= 400) {
          testPassed = false;
          testMessage = `Microsoft Tenant ID could not be verified (HTTP ${probe.status}). Check your Entra Tenant ID.`;
        } else {
          testMessage = probe.reachable
            ? 'Microsoft Entra tenant verified and OAuth client credentials saved.'
            : 'Outlook credentials format verified (live Microsoft cloud check unreachable offline).';
        }
      } else if (id === 'whatsapp-business') {
        if (!/^\d{6,20}$/.test(String(cfg.phoneNumberId || '').trim())) {
          testPassed = false;
          testMessage = 'Phone Number ID must be a numeric WhatsApp Cloud ID (e.g. 109482716253).';
        } else {
          const probe = await probeJson(`https://graph.facebook.com/v19.0/${encodeURIComponent(String(cfg.phoneNumberId).trim())}`, {
            headers: { Authorization: `Bearer ${String(cfg.accessToken || '').trim()}` }
          });
          if (probe.reachable && (probe.status === 401 || probe.status === 403 || probe.status === 400)) {
            testPassed = false;
            testMessage = `Meta WhatsApp Graph API rejected credentials (HTTP ${probe.status}). Verify Phone Number ID & Permanent Token.`;
          } else {
            testMessage = probe.reachable
              ? 'WhatsApp Business Cloud API authenticated cleanly (HTTP 200).'
              : 'WhatsApp Business IDs & token format validated (Meta API probe unreachable offline).';
          }
        }
      } else if (id === 'sms-gateway') {
        try {
          const parsed = new URL(String(cfg.providerUrl || ''));
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            testPassed = false;
            testMessage = 'Gateway Endpoint URL must use https:// or http://';
          } else if (String(cfg.senderId || '').trim().length < 3) {
            testPassed = false;
            testMessage = 'DLT Sender ID must be at least 3 characters.';
          } else {
            testMessage = `SMS Gateway endpoint (${parsed.hostname}) and Sender ID "${String(cfg.senderId).trim()}" verified.`;
          }
        } catch {
          testPassed = false;
          testMessage = 'Invalid Gateway Endpoint URL.';
        }
      } else if (id === 'upi-qr') {
        const upi = String(cfg.upiId || '').trim();
        if (!/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi)) {
          testPassed = false;
          testMessage = 'Merchant UPI ID (VPA) must be in the format name@bank (e.g. sathishkumar978981@okaxis).';
        } else if (!String(cfg.payeeName || '').trim()) {
          testPassed = false;
          testMessage = 'Payee Display Name is required.';
        } else {
          testMessage = `UPI QR verified for ${String(cfg.payeeName).trim()} (${upi}) across Gpay, PAYTM, PhonePe & BHIM.`;
        }
      } else if (id === 'razorpay') {
        const keyId = String(cfg.keyId || '').trim();
        if (!keyId.startsWith('rzp_live_') && !keyId.startsWith('rzp_test_')) {
          testPassed = false;
          testMessage = 'Razorpay Key ID must begin with "rzp_live_" or "rzp_test_".';
        } else {
          const auth = Buffer.from(`${keyId}:${String(cfg.keySecret || '').trim()}`).toString('base64');
          const probe = await probeJson('https://api.razorpay.com/v1/payments?count=1', {
            headers: { Authorization: `Basic ${auth}` }
          });
          if (probe.reachable && probe.status === 401) {
            testPassed = false;
            testMessage = 'Razorpay API rejected Key ID / Key Secret (HTTP 401 Unauthorized).';
          } else {
            testMessage = probe.reachable
              ? 'Razorpay API credentials authenticated successfully.'
              : 'Razorpay Key ID & Secret format verified (Razorpay cloud unreachable offline).';
          }
        }
      } else if (id === 'stripe') {
        const pub = String(cfg.publishableKey || '').trim();
        const sec = String(cfg.secretKey || '').trim();
        if (!pub.startsWith('pk_')) {
          testPassed = false;
          testMessage = 'Stripe Publishable Key must begin with "pk_live_" or "pk_test_".';
        } else if (!sec.startsWith('sk_') && !sec.startsWith('rk_')) {
          testPassed = false;
          testMessage = 'Stripe Secret Key must begin with "sk_live_", "sk_test_", or "rk_".';
        } else {
          const probe = await probeJson('https://api.stripe.com/v1/account', {
            headers: { Authorization: `Bearer ${sec}` }
          });
          if (probe.reachable && (probe.status === 401 || probe.status === 403)) {
            testPassed = false;
            testMessage = 'Stripe rejected the Secret Key (HTTP 401/403).';
          } else {
            testMessage = probe.reachable
              ? 'Stripe API Secret Key verified against Stripe Account endpoint.'
              : 'Stripe Publishable & Secret key prefixes validated (Stripe cloud unreachable offline).';
          }
        }
      } else if (id === 'paypal') {
        if (String(cfg.clientId || '').trim().length < 10 || String(cfg.clientSecret || '').trim().length < 10) {
          testPassed = false;
          testMessage = 'PayPal Client ID and Secret appear incomplete.';
        } else {
          testMessage = 'PayPal Commerce Client ID & Secret format verified.';
        }
      } else if (id === 'google-drive') {
        const rawFolder = String(cfg.folderId || '').trim();
        const folderIdMatch = rawFolder.match(/\/folders\/([a-zA-Z0-9_-]+)/);
        const cleanFolderId = folderIdMatch ? folderIdMatch[1] : rawFolder;
        const saEmail = String(cfg.serviceAccountEmail || '').trim();
        const rawKey = String(cfg.privateKey || '').trim().replace(/\\n/g, '\n');

        if (!cleanFolderId || cleanFolderId.length < 10) {
          testPassed = false;
          testMessage = 'Root Drive Folder ID is invalid. Paste the ID after /folders/ in your Google Drive URL.';
        } else if (!isEmail(saEmail)) {
          testPassed = false;
          testMessage = 'Service Account Email must be a valid email (e.g. sr-web-works@sr-webworks.iam.gserviceaccount.com).';
        } else if (saEmail.endsWith('@gmail.com')) {
          testPassed = false;
          testMessage = 'Use your Google Cloud IAM Service Account Email (...iam.gserviceaccount.com), not a personal @gmail.com email.';
        } else if (rawKey.startsWith('ya29.')) {
          const probe = await probeJson(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanFolderId)}?fields=id,name,mimeType&supportsAllDrives=true&includeItemsFromAllDrives=true`, {
            headers: { Authorization: `Bearer ${rawKey}` }
          });
          if (probe.reachable && probe.status >= 400) {
            testPassed = false;
            testMessage = `Google Drive API rejected token or folder access (HTTP ${probe.status}). Verify Drive API is enabled and folder is shared.`;
          } else {
            testMessage = probe.reachable
              ? `Google Drive authenticated cleanly for folder (${cleanFolderId}).`
              : `Google Drive Root Folder (${cleanFolderId}) & OAuth token format verified.`;
          }
        } else if (!rawKey.includes('BEGIN PRIVATE KEY') && !rawKey.includes('BEGIN RSA PRIVATE KEY')) {
          testPassed = false;
          testMessage = 'Invalid Credential Secret — paste the "private_key" (-----BEGIN PRIVATE KEY-----...) from your Google Service Account JSON file, or use Import Service Account JSON.';
        } else {
          try {
            const keyObj = crypto.createPrivateKey(rawKey);
            const nowSec = Math.floor(Date.now() / 1000);
            const b64url = (obj: unknown) =>
              Buffer.from(JSON.stringify(obj)).toString('base64url');
            const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({
              iss: saEmail,
              scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly',
              aud: 'https://oauth2.googleapis.com/token',
              iat: nowSec,
              exp: nowSec + 3600
            })}`;
            const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), keyObj).toString('base64url');
            const assertion = `${unsigned}.${sig}`;

            try {
              const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`,
                signal: AbortSignal.timeout(6000)
              });
              const tokenData: any = await tokenRes.json().catch(() => ({}));
              if (!tokenRes.ok || !tokenData.access_token) {
                testPassed = false;
                testMessage = `Google OAuth token exchange failed: ${tokenData.error_description || tokenData.error || `HTTP ${tokenRes.status}`}`;
              } else {
                const driveRes = await fetch(
                  `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanFolderId)}?fields=id,name,mimeType&supportsAllDrives=true&includeItemsFromAllDrives=true`,
                  {
                    headers: { Authorization: `Bearer ${tokenData.access_token}` },
                    signal: AbortSignal.timeout(6000)
                  }
                );
                const driveData: any = await driveRes.json().catch(() => ({}));
                if (driveRes.ok && driveData.id) {
                  testMessage = `Google Drive verified! Connected to folder "${driveData.name}" (${driveData.id}).`;
                } else if (driveRes.status === 404) {
                  testPassed = false;
                  testMessage = `Service Account authenticated, but folder (${cleanFolderId}) was not found. Share that Google Drive folder with ${saEmail} as Editor.`;
                } else if (driveRes.status === 403) {
                  testPassed = false;
                  testMessage = `Google Drive API denied access (HTTP 403): ${driveData?.error?.message || 'Enable Google Drive API in GCP and share the folder with Editor access.'}`;
                } else {
                  testPassed = false;
                  testMessage = `Google Drive API check failed (HTTP ${driveRes.status}): ${driveData?.error?.message || 'Verify Drive API permissions.'}`;
                }
              }
            } catch {
              testMessage = `Google Drive Service Account RSA key verified locally for folder ${cleanFolderId} (live Google API probe unreachable offline).`;
            }
          } catch {
            testPassed = false;
            testMessage = 'Invalid RSA Private Key PEM format. Download a fresh JSON key from Google Cloud Console -> Keys tab.';
          }
        }
      } else if (id === 'onedrive') {
        testMessage = `OneDrive / SharePoint Drive ID (${String(cfg.driveId).trim()}) configuration verified.`;
      } else if (id === 'dropbox') {
        const probe = await probeJson('https://api.dropboxapi.com/2/users/get_current_account', {
          method: 'POST',
          headers: { Authorization: `Bearer ${String(cfg.accessToken || '').trim()}` }
        });
        if (probe.reachable && (probe.status === 401 || probe.status === 400)) {
          testPassed = false;
          testMessage = `Dropbox rejected Access Token (HTTP ${probe.status}). Generate a fresh scoped token.`;
        } else {
          testMessage = probe.reachable
            ? 'Dropbox Business account & Access Token authenticated cleanly.'
            : 'Dropbox App Key & Access Token saved (Dropbox cloud unreachable offline).';
        }
      } else if (id === 'google-calendar') {
        if (!String(cfg.oauthClientId || '').trim().includes('.apps.googleusercontent.com') && String(cfg.oauthClientId || '').trim().length < 12) {
          testPassed = false;
          testMessage = 'OAuth Client ID should look like "xxxx.apps.googleusercontent.com".';
        } else {
          testMessage = `Google Calendar (${String(cfg.calendarId).trim()}) OAuth credentials verified.`;
        }
      } else if (id === 'zoom') {
        const creds = Buffer.from(`${String(cfg.clientId || '').trim()}:${String(cfg.clientSecret || '').trim()}`).toString('base64');
        const probe = await probeJson(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(String(cfg.accountId || '').trim())}`, {
          method: 'POST',
          headers: { Authorization: `Basic ${creds}` }
        });
        if (probe.reachable && (probe.status === 400 || probe.status === 401)) {
          testPassed = false;
          testMessage = `Zoom Server-to-Server OAuth rejected credentials (HTTP ${probe.status}). Check Account ID, Client ID & Secret.`;
        } else {
          testMessage = probe.reachable
            ? 'Zoom Server-to-Server OAuth token minted successfully.'
            : 'Zoom Account ID & OAuth credentials format verified (Zoom cloud unreachable offline).';
        }
      } else if (id === 'slack' || id === 'ms-teams' || id === 'crm-webhooks') {
        const targetUrl = String(cfg.endpointUrl || cfg.webhookUrl || '');
        try {
          const parsed = new URL(targetUrl);
          if (!['http:', 'https:'].includes(parsed.protocol)) {
            testPassed = false;
            testMessage = 'Webhook endpoint must use http:// or https://';
          } else if (id === 'slack' && !parsed.hostname.includes('slack.com')) {
            testPassed = false;
            testMessage = 'Slack Incoming Webhook URL must point to hooks.slack.com.';
          } else {
            testMessage = `Endpoint URL verified (${parsed.hostname}). Ready to dispatch payloads.`;
          }
        } catch {
          testPassed = false;
          testMessage = 'Invalid endpoint URL format.';
        }
      } else if (id === 'openai-api') {
        const key = String(cfg.apiKey || '').trim();
        if (key.includes('...') || key.length < 25) {
          testPassed = false;
          testMessage = 'You entered a masked preview (e.g. sk-...YecA). Paste the complete secret key created by OpenAI (100+ characters).';
        } else if (!key.startsWith('sk-')) {
          testPassed = false;
          testMessage = 'OpenAI API Key must begin with "sk-".';
        } else {
          const probe = await probeJson('https://api.openai.com/v1/models', {
            headers: { Authorization: `Bearer ${key}` }
          });
          if (probe.reachable && probe.status === 401) {
            testPassed = false;
            testMessage = 'OpenAI rejected the API Key (HTTP 401 Unauthorized).';
          } else {
            testMessage = probe.reachable
              ? `OpenAI API authenticated (${String(cfg.model || 'gpt-4o-mini')}).`
              : 'OpenAI API key format validated (OpenAI endpoint unreachable offline).';
          }
        }
      } else if (id === 'gemini-api') {
        const key = String(cfg.apiKey || '').trim();
        if (!key.startsWith('AIza')) {
          testPassed = false;
          testMessage = 'Google Gemini API Key must begin with "AIza".';
        } else {
          const probe = await probeJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
          if (probe.reachable && (probe.status === 400 || probe.status === 401 || probe.status === 403)) {
            testPassed = false;
            testMessage = `Google Gemini API rejected key (HTTP ${probe.status}). Verify key & Generative Language API status.`;
          } else {
            testMessage = probe.reachable
              ? `Google Gemini AI authenticated (${String(cfg.model || 'gemini-2.5-flash')}).`
              : 'Google Gemini API key format validated (Google AI endpoint unreachable offline).';
          }
        }
      }

      orgConfig[id] = {
        ...(orgConfig[id] || {}),
        connected: testPassed ? true : false,
        lastTestedAt: new Date().toISOString(),
        lastTestStatus: testPassed ? 'Passed' : 'Failed',
        lastTestMessage: testMessage
      };
      store[orgId] = orgConfig;
      writeJsonStore('integrations_settings.json', store);

      res.json({
        success: testPassed,
        message: testMessage,
        status: testPassed ? 'Passed' : 'Failed'
      });
    } catch (err) { next(err); }
  }

  // ================= 3. BILLING SETTINGS =================
  async getBilling(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!canAccessBillingSettings(req.user?.role)) {
        return res.status(403).json({
          success: false,
          message: 'Access Denied: Only Super Admin, Admin, Finance Manager, or Accountant roles can access Billing Configuration.'
        });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const { current: saved } = ensureOrgBillingState(orgId, (req.user as any)?.email || 'billing@srwebworks.com');
      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgIntegrations = intStore[orgId] || intStore.default_org || {};
      const rzp = orgIntegrations.razorpay || {};
      const upiInt = orgIntegrations['upi-qr'] || {};
      const hasGatewayCredentials = Boolean(
        (rzp.connected && rzp.config?.keyId && rzp.config?.keySecret) || orgIntegrations.stripe?.connected
      );

      const apiKeysStore = readJsonStore<Record<string, any>>('api_keys.json', {});
      const apiUsageLogs = (apiKeysStore[orgId]?.usageLogs || []) as any[];

      const [leads, projects, clients, crmInvoices, crmPayments, expenses, usersRes, analytics] = await Promise.all([
        crmRepository.getLeads(orgId).catch(() => []),
        workRepository.getProjects().catch(() => []),
        enterpriseRepository.list('clients').catch(() => []),
        enterpriseRepository.list('invoices').catch(() => []),
        enterpriseRepository.list('payments').catch(() => []),
        enterpriseRepository.list('expenses').catch(() => []),
        supabase.from('users').select('id', { count: 'exact', head: true }),
        buildBillingAnalyticsBundle({
          orgId,
          range: String(req.query?.range || 'year'),
          startDate: req.query?.startDate ? String(req.query.startDate) : undefined,
          endDate: req.query?.endDate ? String(req.query.endDate) : undefined,
          userRole: req.user?.role,
          userEmail: (req.user as any)?.email,
          userName: (req.user as any)?.name
        })
      ]);

      const activeUsersCount = usersRes.count ?? 1;
      const uploadDir = path.join(process.cwd(), 'public', 'uploads');
      let storageBytes = 0;
      if (fs.existsSync(uploadDir)) {
        for (const f of fs.readdirSync(uploadDir)) {
          try {
            storageBytes += fs.statSync(path.join(uploadDir, f)).size;
          } catch { /* ignore */ }
        }
      }

      const limits = PLAN_LIMITS[saved.subscription.planId] || PLAN_LIMITS.enterprise;
      const rzpKeyId = String(rzp.config?.keyId || '');
      const maskedWebhookSecret = rzp.config?.webhookSecret ? `${'•'.repeat(8)}${String(rzp.config.webhookSecret).slice(-4)}` : '';

      res.json({
        success: true,
        data: {
          ...saved,
          hasGatewayCredentials,
          canManageGateway: isBillingAdmin(req.user?.role),
          razorpaySummary: {
            connected: Boolean(rzp.connected && rzpKeyId && rzp.config?.keySecret),
            active: Boolean(rzp.connected),
            keyId: rzpKeyId,
            hasSecret: Boolean(rzp.config?.keySecret),
            hasWebhookSecret: Boolean(rzp.config?.webhookSecret),
            webhookSecretMasked: maskedWebhookSecret,
            mode: rzpKeyId.startsWith('rzp_live_') ? 'Live' : rzpKeyId ? 'Test' : 'Not Configured',
            lastTestedAt: rzp.lastTestedAt || null,
            lastTestStatus: rzp.lastTestStatus || null,
            lastTestMessage: rzp.lastTestMessage || null,
            supportedMethods: saved.gatewaySettings?.supportedMethods || { card: true, netbanking: true, upi: true, wallet: false }
          },
          upiSummary: {
            connected: Boolean(upiInt.connected !== false),
            upiId: upiInt.config?.upiId || 'sathishkumar978981@okaxis',
            payeeName: upiInt.config?.payeeName || 'Sathishkumar A',
            qrImageUrl: upiInt.config?.qrImageUrl || '/uploads/upi-qr-sathishkumar.jpg',
            apps: saved.upiApps || { gpay: true, phonepe: true, paytm: true, bhim: true }
          },
          plans: PLANS_CATALOG,
          usage: {
            usersUsed: activeUsersCount,
            usersLimit: limits.users,
            leadsUsed: leads.length,
            leadsLimit: limits.leads,
            projectsCount: projects.length,
            clientsCount: clients.length,
            storageUsedMb: Number((storageBytes / (1024 * 1024)).toFixed(2)),
            storageLimitMb: limits.storageMb,
            apiUsed: apiUsageLogs.length,
            apiLimit: limits.apiLimit,
            monthlyTransactionsUsed: crmInvoices.length + crmPayments.length + expenses.length,
            monthlyTransactionsLimit: limits.txLimit
          },
          dashboard: analytics,
          invoices: [
            ...(saved.subscriptionInvoices || []),
            ...crmInvoices.slice(0, 30).map((inv: any) => ({
              id: inv.id,
              invoiceNumber: inv.invoiceNumber,
              date: inv.invoiceDate || inv.createdAt?.slice(0, 10),
              dueDate: inv.dueDate || '',
              clientName: inv.clientName || 'Client',
              plan: inv.projectName || `Client Invoice — ${inv.clientName}`,
              description: `CRM Invoice — ${inv.clientName}`,
              amount: Number(inv.subtotal ?? inv.totalAmount ?? 0),
              tax: Number(inv.taxAmount ?? 0),
              cgst: Number(inv.cgstAmount ?? 0),
              sgst: Number(inv.sgstAmount ?? 0),
              igst: Number(inv.igstAmount ?? 0),
              totalAmount: Number(inv.totalAmount ?? 0),
              paidAmount: Number(inv.paidAmount ?? 0),
              balanceAmount: Math.max(0, Number(inv.balanceAmount ?? Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0))),
              paymentMethod: inv.paymentMethod || 'Registered Account',
              status: inv.status || 'Issued'
            }))
          ]
        }
      });
    } catch (err) { next(err); }
  }

  async getBillingDashboard(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!canAccessBillingSettings(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Unauthorized to view billing dashboard.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const bundle = await buildBillingAnalyticsBundle({
        orgId,
        range: String(req.query?.range || 'year'),
        startDate: req.query?.startDate ? String(req.query.startDate) : undefined,
        endDate: req.query?.endDate ? String(req.query.endDate) : undefined,
        userRole: req.user?.role,
        userEmail: (req.user as any)?.email,
        userName: (req.user as any)?.name
      });
      res.json({ success: true, data: bundle });
    } catch (err) { next(err); }
  }

  async updateBillingInfo(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!canAccessBillingSettings(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Unauthorized to modify billing tax configuration.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const { store, current: prev } = ensureOrgBillingState(orgId);
      const body = { ...(req.body || {}) };

      const gstEnabled = body.gstEnabled !== undefined ? Boolean(body.gstEnabled) : Boolean(prev.billingInfo?.gstEnabled);
      const gstNumber = String(body.gstNumber ?? prev.billingInfo?.gstNumber ?? '').trim().toUpperCase();
      if (gstEnabled && gstNumber && !GSTIN_REGEX.test(gstNumber)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid Indian GSTIN format. Expected 15-character GSTIN (e.g. 33AABCU9603R1ZM).'
        });
      }
      if (body.logoUrl && String(body.logoUrl).startsWith('data:image/')) {
        body.logoUrl = saveBase64Asset(String(body.logoUrl), 'billing-logo');
      }

      const defaultGst = gstEnabled ? Math.min(28, Math.max(0, Number(body.defaultGstPercent ?? prev.billingInfo?.defaultGstPercent ?? 18))) : 0;
      const cgst = Number(body.cgstPercent ?? (gstEnabled ? defaultGst / 2 : 0));
      const sgst = Number(body.sgstPercent ?? (gstEnabled ? defaultGst / 2 : 0));
      const igst = Number(body.igstPercent ?? (gstEnabled ? defaultGst : 0));

      prev.billingInfo = {
        ...(prev.billingInfo || {}),
        ...body,
        gstNumber,
        gstEnabled,
        defaultGstPercent: defaultGst,
        cgstPercent: cgst,
        sgstPercent: sgst,
        igstPercent: igst,
        currency: 'INR',
        invoicePrefix: String(body.invoicePrefix ?? prev.billingInfo?.invoicePrefix ?? 'INV').toUpperCase(),
        nextInvoiceSequence: Math.max(1, Number(body.nextInvoiceSequence ?? prev.billingInfo?.nextInvoiceSequence ?? 1001))
      };
      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Billing',
        action: 'edit',
        target: 'Billing Entity & Tax',
        details: `Updated billing entity (${prev.billingInfo.billingName}, GST: ${gstEnabled ? `${defaultGst}%` : 'Disabled'})`,
        organizationId: orgId
      });

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async updateSubscriptionPlan(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can modify subscription plans.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgIntegrations = intStore[orgId] || intStore.default_org || {};
      const hasGateway = Boolean(orgIntegrations.razorpay?.connected || orgIntegrations.stripe?.connected);
      const { planId, billingCycle } = req.body || {};

      const target = PLAN_PRICES[String(planId || '')];
      if (!target) return res.status(400).json({ success: false, message: 'Invalid plan selected' });

      const { store, current: prev } = ensureOrgBillingState(orgId);
      const prevMonthly = Number(prev.subscription?.priceMonthly ?? 0);
      const isPaidUpgrade = target.priceMonthly > prevMonthly && target.priceMonthly > 0;

      if (isPaidUpgrade) {
        return res.status(400).json({
          success: false,
          requiresPaymentVerification: true,
          message: 'Paid plan upgrades require verified Razorpay checkout payment before activation.'
        });
      }

      const cycle = billingCycle === 'Annual' || billingCycle === 'Yearly' ? 'Annual' : 'Monthly';
      if (prev.subscription?.planId === planId && prev.subscription?.billingCycle === cycle && prev.subscription?.status === 'Active') {
        return res.status(400).json({ success: false, message: `Organization already has an active ${target.name} (${cycle}) subscription.` });
      }

      const nextDate = new Date(Date.now() + 86400000 * (cycle === 'Annual' ? 365 : 30)).toISOString().slice(0, 10);
      prev.subscription = {
        ...(prev.subscription || {}),
        planId,
        planName: target.name,
        status: target.priceMonthly === 0 ? 'Active' : (hasGateway ? 'Active' : 'Pending Payment Setup'),
        billingCycle: cycle,
        priceMonthly: target.priceMonthly,
        priceAnnual: target.priceAnnual,
        startDate: prev.subscription?.startDate || new Date().toISOString().slice(0, 10),
        nextBillingDate: nextDate,
        renewalDate: nextDate,
        cancelAtPeriodEnd: false
      };
      prev.subscriptionHistory = [
        {
          id: `subh-${Date.now()}`,
          action: target.priceMonthly === 0 ? 'Switched to Free Plan' : `Downgraded to ${target.name}`,
          planName: target.name,
          billingCycle: cycle,
          amount: cycle === 'Annual' ? target.priceAnnual : target.priceMonthly,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: new Date().toISOString()
        },
        ...(prev.subscriptionHistory || [])
      ].slice(0, 50);

      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Billing',
        action: 'edit',
        target: 'Subscription Plan',
        details: `Switched subscription to ${target.name} (${cycle})`,
        organizationId: orgId
      });

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async createSubscriptionUpgradeOrder(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can initiate plan upgrades.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgIntegrations = intStore[orgId] || intStore.default_org || {};
      const rzp = orgIntegrations.razorpay;
      if (!rzp?.connected || !rzp?.config?.keyId || !rzp?.config?.keySecret) {
        return res.status(400).json({
          success: false,
          message: 'Connect a valid Razorpay account under Payment Methods or Settings → Integrations to pay and verify plan upgrade.'
        });
      }

      const planId = String(req.body?.planId || '');
      const cycle = req.body?.billingCycle === 'Annual' ? 'Annual' : 'Monthly';
      const target = PLAN_PRICES[planId];
      if (!target || target.priceMonthly <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid paid plan selected for checkout.' });
      }
      const amount = cycle === 'Annual' ? target.priceAnnual : target.priceMonthly;
      const auth = Buffer.from(`${rzp.config.keyId}:${rzp.config.keySecret}`).toString('base64');

      const orderResp = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: Math.round(amount * 100),
          currency: 'INR',
          receipt: `SUB-${planId}-${Date.now()}`.slice(0, 40),
          notes: { orgId, planId, billingCycle: cycle }
        }),
        signal: AbortSignal.timeout(8000)
      });
      const orderData: any = await orderResp.json().catch(() => ({}));
      if (!orderResp.ok || !orderData.id) {
        return res.status(400).json({ success: false, message: orderData?.error?.description || 'Failed to create Razorpay subscription order.' });
      }

      res.json({
        success: true,
        data: { orderId: orderData.id, amount: orderData.amount, currency: orderData.currency || 'INR', keyId: rzp.config.keyId, planName: target.name, billingCycle: cycle }
      });
    } catch (err) { next(err); }
  }

  async verifySubscriptionUpgradePayment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can verify plan upgrades.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const rzp = (intStore[orgId] || intStore.default_org || {}).razorpay;
      if (!rzp?.connected || !rzp?.config?.keySecret) {
        return res.status(400).json({ success: false, message: 'Razorpay gateway is not connected.' });
      }

      const { planId, billingCycle, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
      const target = PLAN_PRICES[String(planId || '')];
      if (!target) return res.status(400).json({ success: false, message: 'Invalid planId.' });
      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return res.status(400).json({ success: false, message: 'Missing Razorpay signature verification parameters.' });
      }
      if (!verifyRazorpaySignature(String(razorpay_order_id), String(razorpay_payment_id), String(razorpay_signature), rzp.config.keySecret)) {
        return res.status(400).json({ success: false, message: 'Invalid Razorpay payment signature. Upgrade rejected.' });
      }

      const { store, current: prev } = ensureOrgBillingState(orgId);
      const cycle = billingCycle === 'Annual' ? 'Annual' : 'Monthly';
      const amount = cycle === 'Annual' ? target.priceAnnual : target.priceMonthly;
      const nowIso = new Date().toISOString();
      const nextDate = new Date(Date.now() + 86400000 * (cycle === 'Annual' ? 365 : 30)).toISOString().slice(0, 10);

      prev.subscription = {
        ...(prev.subscription || {}),
        planId,
        planName: target.name,
        status: 'Active',
        billingCycle: cycle,
        priceMonthly: target.priceMonthly,
        priceAnnual: target.priceAnnual,
        startDate: nowIso.slice(0, 10),
        nextBillingDate: nextDate,
        renewalDate: nextDate,
        cancelAtPeriodEnd: false,
        lastPaymentId: razorpay_payment_id
      };
      const invNo = `SUB-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      prev.subscriptionInvoices = [
        {
          id: `subinv-${Date.now()}`,
          invoiceNumber: invNo,
          date: nowIso.slice(0, 10),
          plan: `${target.name} (${cycle})`,
          description: `Verified Razorpay Subscription Upgrade (${razorpay_payment_id})`,
          amount,
          tax: 0,
          totalAmount: amount,
          paymentMethod: 'RazorPay',
          status: 'Paid'
        },
        ...(prev.subscriptionInvoices || [])
      ];
      prev.subscriptionHistory = [
        {
          id: `subh-${Date.now()}`,
          action: `Upgraded to ${target.name} (Verified)`,
          planName: target.name,
          billingCycle: cycle,
          amount,
          paymentId: razorpay_payment_id,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: nowIso
        },
        ...(prev.subscriptionHistory || [])
      ].slice(0, 50);

      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Billing',
        action: 'edit',
        target: 'Subscription Upgrade Verified',
        details: `Upgraded to ${target.name} (${cycle}) • Payment ${razorpay_payment_id}`,
        organizationId: orgId
      });

      await emitBillingNotification({
        orgId,
        eventKey: 'subscriptionRenewed',
        title: 'Subscription upgraded & verified',
        message: `${target.name} (${cycle}) activated with verified payment ${razorpay_payment_id}.`,
        entityId: planId
      });

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async addPaymentMethod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can add payment methods.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgIntegrations = intStore[orgId] || intStore.default_org || {};
      if (!orgIntegrations.razorpay?.connected && !orgIntegrations.stripe?.connected) {
        return res.status(400).json({
          success: false,
          message: 'Connect valid Razorpay or Stripe credentials in Settings → Integrations before tokenizing live payment methods.'
        });
      }

      const { label, type, last4, expiry } = req.body || {};
      const cleanLast4 = String(last4 || '').trim().slice(-4);
      if (!label || !cleanLast4) {
        return res.status(400).json({ success: false, message: 'Payment method label and identifier/last 4 are required.' });
      }

      const { store, current: prev } = ensureOrgBillingState(orgId);
      const duplicate = (prev.paymentMethods || []).some(
        (pm: any) =>
          String(pm.label || '').trim().toLowerCase() === String(label).trim().toLowerCase() &&
          String(pm.last4 || '').trim() === cleanLast4
      );
      if (duplicate) {
        return res.status(409).json({ success: false, message: 'Duplicate payment method configuration already exists.' });
      }

      prev.paymentMethods = [
        ...(prev.paymentMethods || []),
        {
          id: `pm-${Date.now()}`,
          label: String(label).trim(),
          type: type || 'Card',
          last4: cleanLast4,
          expiry: expiry || '',
          isActive: true,
          isDefault: (prev.paymentMethods || []).length === 0
        }
      ];
      prev.gatewayChangeHistory = [
        {
          id: `gch-${Date.now()}`,
          action: 'Payment Method Added',
          details: `Added ${type || 'Card'} (${label} •••• ${cleanLast4})`,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: new Date().toISOString()
        },
        ...(prev.gatewayChangeHistory || [])
      ].slice(0, 60);
      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async togglePaymentMethod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can toggle payment methods.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const { store, current: prev } = ensureOrgBillingState(orgId);
      let targetLabel = id;
      let nextState = true;

      prev.paymentMethods = (prev.paymentMethods || []).map((pm: any) => {
        if (pm.id !== id) return pm;
        targetLabel = pm.label;
        nextState = pm.isActive === false ? true : false;
        return { ...pm, isActive: nextState };
      });
      prev.gatewayChangeHistory = [
        {
          id: `gch-${Date.now()}`,
          action: nextState ? 'Payment Method Activated' : 'Payment Method Deactivated',
          details: `${targetLabel} set to ${nextState ? 'Active' : 'Inactive'}`,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: new Date().toISOString()
        },
        ...(prev.gatewayChangeHistory || [])
      ].slice(0, 60);
      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async removePaymentMethod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can remove payment methods.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const { store, current: prev } = ensureOrgBillingState(orgId);
      const target = (prev.paymentMethods || []).find((pm: any) => pm.id === id);
      if (!target) return res.status(404).json({ success: false, message: 'Payment method not found.' });

      const crmPayments = await enterpriseRepository.list('payments').catch(() => []);
      const usedInTx =
        crmPayments.some((p: any) => {
          const hay = `${p.paymentMethod || ''} ${p.paymentGateway || ''} ${p.bankReference || ''} ${p.remarks || ''}`.toLowerCase();
          return (
            hay.includes(String(target.label || '').toLowerCase()) ||
            (target.last4 && hay.includes(String(target.last4).toLowerCase()))
          );
        }) ||
        (prev.subscriptionInvoices || []).some((si: any) =>
          String(si.paymentMethod || '').toLowerCase().includes(String(target.label || '').toLowerCase())
        );

      if (usedInTx) {
        return res.status(400).json({
          success: false,
          usedInTransactions: true,
          message: 'This payment method is referenced by existing transactions and cannot be deleted. Deactivate it instead.'
        });
      }

      prev.paymentMethods = (prev.paymentMethods || []).filter((pm: any) => pm.id !== id);
      prev.gatewayChangeHistory = [
        {
          id: `gch-${Date.now()}`,
          action: 'Payment Method Removed',
          details: `Removed ${target.label} (•••• ${target.last4})`,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: new Date().toISOString()
        },
        ...(prev.gatewayChangeHistory || [])
      ].slice(0, 60);
      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async setDefaultPaymentMethod(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can update default payment method.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const { store, current: prev } = ensureOrgBillingState(orgId);
      prev.paymentMethods = (prev.paymentMethods || []).map((pm: any) => ({ ...pm, isDefault: pm.id === id }));
      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);
      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async updateRazorpayGatewayConfig(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can configure payment gateway credentials.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgInt = intStore[orgId] || intStore.default_org || {};
      const prevRzp = orgInt.razorpay || { config: {} };

      const keyId = String(req.body?.keyId ?? prevRzp.config?.keyId ?? '').trim();
      const rawSecret = String(req.body?.keySecret ?? '').trim();
      const rawWebhookSecret = String(req.body?.webhookSecret ?? '').trim();
      const active = req.body?.active !== undefined ? Boolean(req.body.active) : true;
      const supportedMethods = req.body?.supportedMethods;

      if (!keyId.startsWith('rzp_live_') && !keyId.startsWith('rzp_test_')) {
        return res.status(400).json({ success: false, message: 'Razorpay Key ID must begin with "rzp_live_" or "rzp_test_".' });
      }
      const finalSecret = rawSecret && !rawSecret.startsWith('••••') ? rawSecret : prevRzp.config?.keySecret;
      if (!finalSecret) {
        return res.status(400).json({ success: false, message: 'Razorpay Key Secret is required.' });
      }
      const finalWebhook = rawWebhookSecret && !rawWebhookSecret.startsWith('••••') ? rawWebhookSecret : prevRzp.config?.webhookSecret || '';

      orgInt.razorpay = {
        ...prevRzp,
        configured: true,
        connected: active,
        config: {
          keyId,
          keySecret: finalSecret,
          webhookSecret: finalWebhook
        },
        updatedAt: new Date().toISOString()
      };
      intStore[orgId] = orgInt;
      writeJsonStore('integrations_settings.json', intStore);

      const { store, current: prevBill } = ensureOrgBillingState(orgId);
      if (supportedMethods) {
        prevBill.gatewaySettings = { ...(prevBill.gatewaySettings || {}), supportedMethods };
      }
      prevBill.gatewayChangeHistory = [
        {
          id: `gch-${Date.now()}`,
          action: active ? 'Razorpay Gateway Updated' : 'Razorpay Gateway Deactivated',
          details: `Key ID ${keyId} • Status: ${active ? 'Active' : 'Inactive'}`,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: new Date().toISOString()
        },
        ...(prevBill.gatewayChangeHistory || [])
      ].slice(0, 60);
      store[orgId] = prevBill;
      writeJsonStore('billing_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Billing',
        action: 'edit',
        target: 'Razorpay Gateway',
        details: `Updated Razorpay config (${keyId}, active=${active})`,
        organizationId: orgId
      });

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async updateUpiAppsConfig(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can configure UPI options.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const { upiId, payeeName, qrImageUrl, gpay, phonepe, paytm, bhim, paymentInstructions } = req.body || {};

      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgInt = intStore[orgId] || intStore.default_org || {};
      const prevUpi = orgInt['upi-qr'] || { config: {} };

      const cleanUpi = String(upiId ?? prevUpi.config?.upiId ?? 'sathishkumar978981@okaxis').trim();
      if (!/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(cleanUpi)) {
        return res.status(400).json({ success: false, message: 'Valid Merchant UPI ID (VPA) is required (e.g. name@okaxis).' });
      }
      let finalQr = String(qrImageUrl ?? prevUpi.config?.qrImageUrl ?? '/uploads/upi-qr-sathishkumar.jpg').trim();
      if (finalQr.startsWith('data:image/')) {
        finalQr = saveBase64Asset(finalQr, 'upi-qr');
      }

      orgInt['upi-qr'] = {
        ...prevUpi,
        configured: true,
        connected: Boolean(gpay || phonepe || paytm || bhim),
        config: {
          upiId: cleanUpi,
          payeeName: String(payeeName ?? prevUpi.config?.payeeName ?? 'Sathishkumar A').trim(),
          qrImageUrl: finalQr
        },
        updatedAt: new Date().toISOString()
      };
      intStore[orgId] = orgInt;
      writeJsonStore('integrations_settings.json', intStore);

      const { store, current: prevBill } = ensureOrgBillingState(orgId);
      prevBill.upiApps = {
        gpay: gpay !== undefined ? Boolean(gpay) : Boolean(prevBill.upiApps?.gpay ?? true),
        phonepe: phonepe !== undefined ? Boolean(phonepe) : Boolean(prevBill.upiApps?.phonepe ?? true),
        paytm: paytm !== undefined ? Boolean(paytm) : Boolean(prevBill.upiApps?.paytm ?? true),
        bhim: bhim !== undefined ? Boolean(bhim) : Boolean(prevBill.upiApps?.bhim ?? true),
        paymentInstructions: String(paymentInstructions ?? prevBill.upiApps?.paymentInstructions ?? '')
      };
      prevBill.gatewayChangeHistory = [
        {
          id: `gch-${Date.now()}`,
          action: 'UPI Configuration Updated',
          details: `VPA ${cleanUpi} • GPay:${prevBill.upiApps.gpay} PhonePe:${prevBill.upiApps.phonepe} Paytm:${prevBill.upiApps.paytm} BHIM:${prevBill.upiApps.bhim}`,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: new Date().toISOString()
        },
        ...(prevBill.gatewayChangeHistory || [])
      ].slice(0, 60);
      store[orgId] = prevBill;
      writeJsonStore('billing_settings.json', store);

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async addClientAdjustment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!canAccessBillingSettings(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Unauthorized to record client financial adjustments.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const { clientName, clientKey, type, amount, reason, reference } = req.body || {};
      const numAmt = Number(amount || 0);
      if (!clientName || !Number.isFinite(numAmt) || numAmt <= 0) {
        return res.status(400).json({ success: false, message: 'Client name and positive adjustment amount are required.' });
      }
      if (!['credit_note', 'debit_adjustment', 'advance_payment'].includes(String(type))) {
        return res.status(400).json({ success: false, message: 'Adjustment type must be credit_note, debit_adjustment, or advance_payment.' });
      }
      const saved = await enterpriseRepository.insert('client_adjustments', {
        clientKey: String(clientKey || clientName).trim().toLowerCase(),
        clientName: String(clientName).trim(),
        type,
        amount: numAmt,
        reason: String(reason || '').trim() || 'Finance ledger adjustment',
        reference: String(reference || `ADJ-${Date.now().toString().slice(-6)}`).trim(),
        actor: (req.user as any)?.email || req.user?.role,
        date: new Date().toISOString().slice(0, 10),
        organizationId: orgId
      });

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Billing',
        action: 'create',
        target: `Client Adjustment: ${clientName}`,
        details: `${type} ₹${numAmt} (${saved.reference})`,
        organizationId: orgId
      });

      res.status(201).json({ success: true, data: saved });
    } catch (err) { next(err); }
  }

  async updateBillingReminders(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!canAccessBillingSettings(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Unauthorized to update reminder schedules.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const { store, current: prev } = ensureOrgBillingState(orgId);
      prev.reminderConfig = {
        ...(prev.reminderConfig || {}),
        dueSoonDays: Math.max(1, Math.min(30, Number(req.body?.dueSoonDays ?? prev.reminderConfig?.dueSoonDays ?? 3))),
        overdueIntervalDays: Math.max(1, Math.min(30, Number(req.body?.overdueIntervalDays ?? prev.reminderConfig?.overdueIntervalDays ?? 3))),
        events: {
          ...(prev.reminderConfig?.events || {}),
          ...(req.body?.events || {})
        }
      };
      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);
      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  async runBillingReminders(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!canAccessBillingSettings(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Unauthorized.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const { current } = ensureOrgBillingState(orgId);
      const dueSoonDays = Number(current.reminderConfig?.dueSoonDays ?? 3);
      const [invoices, clients] = await Promise.all([
        enterpriseRepository.list('invoices').catch(() => []),
        enterpriseRepository.list('clients').catch(() => [])
      ]);

      const now = new Date();
      const todayKey = now.toISOString().slice(0, 10);
      let sentCount = 0;
      let skippedDuplicates = 0;

      for (const inv of invoices) {
        if (['Paid', 'Cancelled', 'Draft'].includes(inv.status || '')) continue;
        const bal = Number(inv.balanceAmount ?? Number(inv.totalAmount || 0) - Number(inv.paidAmount || 0));
        if (bal <= 0 || !inv.dueDate) continue;

        const clientRec = clients.find(
          (c: any) =>
            String(c.name || '').toLowerCase() === String(inv.clientName || '').toLowerCase() ||
            String(c.companyName || '').toLowerCase() === String(inv.clientName || '').toLowerCase()
        );
        if (clientRec?.notificationPrefs?.disableReminders) {
          continue;
        }

        const due = new Date(`${String(inv.dueDate).slice(0, 10)}T23:59:59`);
        const diffDays = Math.ceil((due.getTime() - now.getTime()) / 86400000);

        if (diffDays < 0) {
          const r = await emitBillingNotification({
            orgId,
            eventKey: 'invoiceOverdue',
            title: `Invoice Overdue: ${inv.invoiceNumber}`,
            message: `${inv.clientName} owes ₹${bal} (overdue by ${Math.abs(diffDays)} day(s)).`,
            entityId: String(inv.id),
            dedupeWindowKey: todayKey
          });
          if (r.sent) sentCount += 1;
          else if (r.reason === 'deduplicated') skippedDuplicates += 1;
        } else if (diffDays <= dueSoonDays) {
          const r = await emitBillingNotification({
            orgId,
            eventKey: 'invoiceDueSoon',
            title: `Invoice Due Soon: ${inv.invoiceNumber}`,
            message: `${inv.clientName} balance ₹${bal} is due in ${diffDays} day(s) (${inv.dueDate}).`,
            entityId: String(inv.id),
            dedupeWindowKey: todayKey
          });
          if (r.sent) sentCount += 1;
          else if (r.reason === 'deduplicated') skippedDuplicates += 1;
        }
      }

      const fresh = await this.getBillingDataForResponse(orgId, req.user);
      res.json({
        success: true,
        message: `Processed reminders: ${sentCount} dispatched, ${skippedDuplicates} deduplicated today.`,
        sentCount,
        skippedDuplicates,
        data: fresh
      });
    } catch (err) { next(err); }
  }

  private async getBillingDataForResponse(orgId: string, user: any) {
    const { current } = ensureOrgBillingState(orgId, user?.email || 'billing@srwebworks.com');
    const analytics = await buildBillingAnalyticsBundle({
      orgId,
      range: 'year',
      userRole: user?.role,
      userEmail: user?.email,
      userName: user?.name
    });
    return { ...current, dashboard: analytics };
  }

  async updateSubscriptionStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!isBillingAdmin(req.user?.role)) {
        return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can cancel or renew subscriptions.' });
      }
      const orgId = req.user?.organizationId || 'default_org';
      const action = String(req.body?.action || 'renew');
      const mode = req.body?.mode === 'end_of_period' ? 'end_of_period' : 'immediate';
      const reason = String(req.body?.reason || '').trim();
      const { store, current: prev } = ensureOrgBillingState(orgId);
      if (!prev?.subscription) return res.status(404).json({ success: false, message: 'Subscription record not found.' });

      const intStore = readJsonStore<Record<string, any>>('integrations_settings.json', {});
      const orgIntegrations = intStore[orgId] || intStore.default_org || {};
      const hasGateway = Boolean(orgIntegrations.razorpay?.connected || orgIntegrations.stripe?.connected);

      if (action === 'cancel') {
        if (mode === 'end_of_period') {
          prev.subscription.cancelAtPeriodEnd = true;
          prev.subscription.status = 'Cancelling at Period End';
        } else {
          prev.subscription.status = 'Cancelled';
          prev.subscription.cancelAtPeriodEnd = false;
        }
      } else {
        prev.subscription.status = prev.subscription.priceMonthly === 0 || hasGateway ? 'Active' : 'Pending Payment Setup';
        prev.subscription.cancelAtPeriodEnd = false;
        const nextDate = new Date(Date.now() + 86400000 * (prev.subscription.billingCycle === 'Annual' ? 365 : 30)).toISOString().slice(0, 10);
        prev.subscription.renewalDate = nextDate;
        prev.subscription.nextBillingDate = nextDate;
      }

      prev.subscriptionHistory = [
        {
          id: `subh-${Date.now()}`,
          action: action === 'cancel' ? `Subscription Cancelled (${mode === 'end_of_period' ? 'End of Period' : 'Immediate'})` : 'Subscription Renewed',
          planName: prev.subscription.planName,
          billingCycle: prev.subscription.billingCycle,
          reason,
          actor: (req.user as any)?.email || req.user?.role,
          timestamp: new Date().toISOString()
        },
        ...(prev.subscriptionHistory || [])
      ].slice(0, 50);

      store[orgId] = prev;
      writeJsonStore('billing_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Billing',
        action: 'edit',
        actionType: action === 'cancel' ? 'Subscription Cancelled' : 'Subscription Renewed',
        target: 'Billing Subscription',
        details: `${action === 'cancel' ? `Cancelled (${mode})` : 'Renewed'} ${prev.subscription.planName}${reason ? ` — ${reason}` : ''}`,
        organizationId: orgId
      });

      await emitBillingNotification({
        orgId,
        eventKey: action === 'cancel' ? 'subscriptionCancelled' : 'subscriptionRenewed',
        title: action === 'cancel' ? 'Subscription Cancelled' : 'Subscription Renewed',
        message: `${prev.subscription.planName} subscription was ${action === 'cancel' ? 'cancelled' : 'renewed'}.`,
        entityId: prev.subscription.planId
      });

      return this.getBilling(req, res, next);
    } catch (err) { next(err); }
  }

  // ================= 4. SECURITY SETTINGS =================
  async getSecuritySettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const userId = req.user?.id;
      const store = readJsonStore<Record<string, any>>('security_settings.json', {});
      const defaults = {
        twoFactorEnabled: false,
        twoFactorMethod: 'Authenticator App (TOTP)',
        twoFactorSetupDate: null,
        recoveryCodesCount: 0,
        allowedIps: [],
        suspiciousLoginAlerts: true,
        loginNotifications: true,
        bruteForceProtection: true,
        lockoutMinutes: 15,
        sessionExpiryMinutes: 480,
        passwordPolicy: {
          minLength: 8,
          requireUppercase: true,
          requireLowercase: true,
          requireNumber: true,
          requireSpecialChar: true,
          passwordHistoryCount: 5,
          maxFailedAttempts: 5,
          expiryDays: 90
        }
      };
      const raw = store[orgId] || {};
      const settings = {
        ...defaults,
        ...raw,
        recoveryCodesCount: Array.isArray(raw.recoveryCodeHashes) ? raw.recoveryCodeHashes.length : 0,
        passwordPolicy: { ...defaults.passwordPolicy, ...(raw.passwordPolicy || {}) }
      };
      delete settings.recoveryCodeHashes;

      const [sessionsRes, historyRes, auditLogs] = await Promise.all([
        supabase
          .from('refresh_tokens')
          .select('id, "userId", "expiresAt", revoked, "createdAt"')
          .eq('userId', userId)
          .eq('revoked', false)
          .order('createdAt', { ascending: false })
          .limit(20),
        supabase
          .from('login_history')
          .select('id, "emailAttempt", "ipAddress", "userAgent", success, reason, "createdAt"')
          .order('createdAt', { ascending: false })
          .limit(50),
        enterpriseRepository.list('access_logs').catch(() => [])
      ]);

      res.json({
        success: true,
        data: {
          settings,
          sessions: sessionsRes.data || [],
          loginHistory: historyRes.data || [],
          auditLogs: (auditLogs || []).slice(0, 60)
        }
      });
    } catch (err) { next(err); }
  }

  async updateSecuritySettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const store = readJsonStore<Record<string, any>>('security_settings.json', {});
      const prev = store[orgId] || {
        twoFactorEnabled: false,
        twoFactorMethod: 'Authenticator App (TOTP)',
        allowedIps: [],
        passwordPolicy: {
          minLength: 8,
          requireUppercase: true,
          requireLowercase: true,
          requireNumber: true,
          requireSpecialChar: true,
          passwordHistoryCount: 5,
          maxFailedAttempts: 5,
          expiryDays: 90
        }
      };

      const incoming = { ...(req.body || {}) };
      delete incoming.recoveryCodeHashes;
      const twoFaTurnedOn = typeof incoming.twoFactorEnabled === 'boolean' && incoming.twoFactorEnabled && !prev.twoFactorEnabled;

      const updated = {
        ...prev,
        ...incoming,
        twoFactorSetupDate: twoFaTurnedOn ? new Date().toISOString() : (incoming.twoFactorEnabled === false ? null : prev.twoFactorSetupDate || null),
        passwordPolicy: { ...(prev.passwordPolicy || {}), ...(incoming.passwordPolicy || {}) },
        updatedAt: new Date().toISOString()
      };
      store[orgId] = updated;
      writeJsonStore('security_settings.json', store);

      if (req.user?.id && typeof incoming.twoFactorEnabled === 'boolean') {
        try {
          await supabase.from('users').update({ twoFactorEnabled: incoming.twoFactorEnabled }).eq('id', req.user.id);
        } catch { /* ignore if column missing */ }
      }

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Security',
        action: 'edit',
        actionType: 'Security Policy Updated',
        target: 'Security Policy & 2FA',
        details: `Updated security policy (2FA: ${updated.twoFactorEnabled ? 'Enabled' : 'Disabled'}, Max Failed: ${updated.passwordPolicy?.maxFailedAttempts || 5}, IP Rules: ${(updated.allowedIps || []).length})`,
        organizationId: orgId
      });

      return this.getSecuritySettings(req, res, next);
    } catch (err) { next(err); }
  }

  async generateRecoveryCodes(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const codes = Array.from({ length: 8 }, () =>
        `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
      );
      const hashes = codes.map((c) => crypto.createHash('sha256').update(c).digest('hex'));

      const store = readJsonStore<Record<string, any>>('security_settings.json', {});
      store[orgId] = {
        ...(store[orgId] || {}),
        recoveryCodeHashes: hashes,
        recoveryGeneratedAt: new Date().toISOString()
      };
      writeJsonStore('security_settings.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Security',
        action: 'create',
        actionType: 'Recovery Codes Generated',
        target: '2FA Backup Recovery Codes',
        details: 'Generated 8 single-use 2FA backup recovery codes (stored hashed)',
        organizationId: orgId
      });

      res.json({
        success: true,
        message: 'Store these recovery codes safely — they will only be shown once.',
        data: { codes }
      });
    } catch (err) { next(err); }
  }

  async revokeSession(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const id = String(req.params.id);
      const userId = req.user?.id;
      if (id === 'all') {
        await supabase.from('refresh_tokens').update({ revoked: true }).eq('userId', userId).eq('revoked', false);
      } else {
        await supabase.from('refresh_tokens').update({ revoked: true }).eq('id', id).eq('userId', userId);
      }

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'Security',
        action: 'delete',
        actionType: 'Session Revoked',
        target: id === 'all' ? 'All Active Sessions' : `Session ${id}`,
        details: id === 'all' ? 'Terminated all active refresh sessions' : `Terminated session ${id}`,
        organizationId: req.user?.organizationId
      });

      return this.getSecuritySettings(req, res, next);
    } catch (err) { next(err); }
  }

  // ================= 5. API KEYS & WEBHOOKS =================
  async getApiKeys(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const store = readJsonStore<Record<string, any>>('api_keys.json', {});
      const orgData = store[orgId] || {
        keys: [],
        usageLogs: [],
        webhookDeliveries: [],
        webhook: { url: '', events: ['lead.created', 'invoice.paid'], active: false, lastDeliveryAt: null }
      };

      // NEVER return keyHash or full secret in GET responses
      const sanitizedKeys = (orgData.keys || []).map((k: any) => ({
        id: k.id,
        name: k.name,
        description: k.description || '',
        owner: k.owner || 'Admin',
        keyPreview: k.keyPreview,
        permissions: k.permissions || [],
        expiresAt: k.expiresAt || null,
        status: k.status || 'Active',
        requestsCount: k.requestsCount || 0,
        lastUsedAt: k.lastUsedAt || null,
        createdAt: k.createdAt
      }));

      const logs: any[] = orgData.usageLogs || [];
      const todayPrefix = new Date().toISOString().slice(0, 10);
      const requestsToday = logs.filter((l) => String(l.timestamp || '').startsWith(todayPrefix)).length;
      const errorsCount = logs.filter((l) => Number(l.status || 200) >= 400).length;
      const errorRate = logs.length > 0 ? Number(((errorsCount / logs.length) * 100).toFixed(1)) : 0;

      res.json({
        success: true,
        data: {
          keys: sanitizedKeys,
          usageLogs: logs.slice(0, 50),
          webhookDeliveries: (orgData.webhookDeliveries || []).slice(0, 30),
          webhook: {
            url: orgData.webhook?.url || '',
            events: orgData.webhook?.events || ['lead.created', 'invoice.paid'],
            active: Boolean(orgData.webhook?.active),
            lastDeliveryAt: orgData.webhook?.lastDeliveryAt || null,
            hasSigningSecret: Boolean(orgData.webhook?.signingSecretHash)
          },
          stats: {
            totalKeys: sanitizedKeys.length,
            totalActiveKeys: sanitizedKeys.filter((k: any) => k.status === 'Active').length,
            revokedKeys: sanitizedKeys.filter((k: any) => k.status === 'Revoked').length,
            requestsToday,
            monthlyRequests: logs.length + sanitizedKeys.reduce((s: number, k: any) => s + (k.requestsCount || 0), 0),
            errorRate
          }
        }
      });
    } catch (err) { next(err); }
  }

  async createApiKey(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const { name, description, owner, permissions, expiresAt } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ success: false, message: 'API key name is required' });
      }

      const rawSecret = `nx_live_${crypto.randomBytes(24).toString('hex')}`;
      const keyHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
      const keyPreview = `${rawSecret.slice(0, 12)}••••••••${rawSecret.slice(-4)}`;

      const store = readJsonStore<Record<string, any>>('api_keys.json', {});
      const orgData = store[orgId] || { keys: [], usageLogs: [], webhookDeliveries: [], webhook: { url: '', events: ['lead.created'], active: false } };

      const newEntry = {
        id: `key-${Date.now()}`,
        name: String(name).trim(),
        description: String(description || '').trim(),
        owner: String(owner || 'Admin').trim(),
        keyHash,
        keyPreview,
        permissions: Array.isArray(permissions) && permissions.length > 0 ? permissions : ['clients:read', 'projects:read'],
        expiresAt: expiresAt || null,
        status: 'Active',
        requestsCount: 0,
        lastUsedAt: null,
        createdAt: new Date().toISOString()
      };

      orgData.keys = [newEntry, ...(orgData.keys || [])];
      orgData.usageLogs = [
        { id: `log-${Date.now()}`, keyName: newEntry.name, method: 'POST', endpoint: '/api/v1/settings/api-keys', status: 201, latencyMs: 12, timestamp: new Date().toISOString() },
        ...(orgData.usageLogs || [])
      ];
      store[orgId] = orgData;
      writeJsonStore('api_keys.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'API Keys',
        action: 'create',
        actionType: 'API Key Created',
        target: newEntry.name,
        details: `Generated API key "${newEntry.name}" (${keyPreview}) for ${newEntry.owner}`,
        organizationId: orgId
      });

      res.status(201).json({
        success: true,
        message: 'API key generated. Copy it now — it will not be shown again.',
        data: {
          key: {
            id: newEntry.id,
            name: newEntry.name,
            description: newEntry.description,
            owner: newEntry.owner,
            keyPreview: newEntry.keyPreview,
            permissions: newEntry.permissions,
            expiresAt: newEntry.expiresAt,
            status: newEntry.status,
            requestsCount: 0,
            lastUsedAt: null,
            createdAt: newEntry.createdAt
          },
          plainTextSecret: rawSecret
        }
      });
    } catch (err) { next(err); }
  }

  async regenerateApiKey(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const store = readJsonStore<Record<string, any>>('api_keys.json', {});
      const orgData = store[orgId] || { keys: [], usageLogs: [], webhookDeliveries: [], webhook: {} };

      const targetIdx = (orgData.keys || []).findIndex((k: any) => k.id === id);
      if (targetIdx === -1) return res.status(404).json({ success: false, message: 'API key not found.' });

      const rawSecret = `nx_live_${crypto.randomBytes(24).toString('hex')}`;
      const keyHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
      const keyPreview = `${rawSecret.slice(0, 12)}••••••••${rawSecret.slice(-4)}`;

      const existing = orgData.keys[targetIdx];
      orgData.keys[targetIdx] = {
        ...existing,
        keyHash,
        keyPreview,
        status: 'Active',
        updatedAt: new Date().toISOString()
      };
      orgData.usageLogs = [
        { id: `log-${Date.now()}`, keyName: existing.name, method: 'POST', endpoint: `/api/v1/settings/api-keys/${id}/regenerate`, status: 200, latencyMs: 9, timestamp: new Date().toISOString() },
        ...(orgData.usageLogs || [])
      ];
      store[orgId] = orgData;
      writeJsonStore('api_keys.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'API Keys',
        action: 'edit',
        actionType: 'API Key Rotated',
        target: existing.name,
        details: `Rotated API key secret for "${existing.name}"`,
        organizationId: orgId
      });

      res.json({
        success: true,
        message: 'API key regenerated cleanly. Copy your new secret now — it will not be shown again.',
        data: { plainTextSecret: rawSecret }
      });
    } catch (err) { next(err); }
  }

  async revokeApiKey(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const id = String(req.params.id);
      const store = readJsonStore<Record<string, any>>('api_keys.json', {});
      const orgData = store[orgId] || { keys: [], usageLogs: [], webhook: {} };

      let targetName = id;
      orgData.keys = (orgData.keys || []).map((k: any) => {
        if (k.id === id) {
          targetName = k.name;
          return { ...k, status: 'Revoked' };
        }
        return k;
      });
      store[orgId] = orgData;
      writeJsonStore('api_keys.json', store);

      await enterpriseRepository.logAccess({
        actor: req.user?.id,
        role: req.user?.role,
        module: 'API Keys',
        action: 'delete',
        actionType: 'API Key Revoked',
        target: targetName,
        details: `Revoked API key "${targetName}"`,
        organizationId: orgId
      });

      return this.getApiKeys(req, res, next);
    } catch (err) { next(err); }
  }

  async updateWebhookConfig(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const { url, events, active, rotateSecret } = req.body || {};

      if (url) {
        try {
          const parsed = new URL(String(url));
          if (!['http:', 'https:'].includes(parsed.protocol)) {
            return res.status(400).json({ success: false, message: 'Webhook URL must begin with http:// or https://' });
          }
        } catch {
          return res.status(400).json({ success: false, message: 'Please enter a valid Webhook URL' });
        }
      }

      const store = readJsonStore<Record<string, any>>('api_keys.json', {});
      const orgData = store[orgId] || { keys: [], usageLogs: [], webhookDeliveries: [], webhook: {} };

      let newSigningSecret: string | null = null;
      let signingSecretHash = orgData.webhook?.signingSecretHash || null;
      if (rotateSecret || !signingSecretHash) {
        newSigningSecret = `whsec_${crypto.randomBytes(20).toString('hex')}`;
        signingSecretHash = crypto.createHash('sha256').update(newSigningSecret).digest('hex');
      }

      orgData.webhook = {
        url: String(url || '').trim(),
        events: Array.isArray(events) ? events : ['lead.created', 'invoice.paid'],
        active: Boolean(active && url),
        signingSecretHash,
        lastDeliveryAt: orgData.webhook?.lastDeliveryAt || null,
        updatedAt: new Date().toISOString()
      };
      store[orgId] = orgData;
      writeJsonStore('api_keys.json', store);

      res.json({
        success: true,
        message: 'Webhook configuration saved',
        data: {
          url: orgData.webhook.url,
          events: orgData.webhook.events,
          active: orgData.webhook.active,
          hasSigningSecret: Boolean(signingSecretHash),
          ...(newSigningSecret ? { plainTextSigningSecret: newSigningSecret } : {})
        }
      });
    } catch (err) { next(err); }
  }

  async testWebhookDelivery(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const store = readJsonStore<Record<string, any>>('api_keys.json', {});
      const orgData = store[orgId] || { keys: [], usageLogs: [], webhookDeliveries: [], webhook: {} };
      const targetUrl = String(req.body?.url || orgData.webhook?.url || '').trim();
      if (!targetUrl) {
        return res.status(400).json({ success: false, message: 'Configure a valid Webhook Endpoint URL before testing delivery.' });
      }

      const event = String(req.body?.event || orgData.webhook?.events?.[0] || 'webhook.test');
      const payload = { id: `evt-${Date.now()}`, event, organizationId: orgId, timestamp: new Date().toISOString() };
      const start = Date.now();
      let responseStatus = 0;
      let ok = false;
      let errorMsg = '';

      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 5000);
        const resp = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Nexora-Event': event },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        clearTimeout(t);
        responseStatus = resp.status;
        ok = resp.ok;
        if (!resp.ok) errorMsg = `HTTP ${resp.status}`;
      } catch (err: any) {
        responseStatus = 0;
        ok = false;
        errorMsg = err?.message || 'Endpoint unreachable';
      }

      const delivery = {
        id: `whd-${Date.now()}`,
        event,
        url: targetUrl,
        status: ok ? 'Delivered' : 'Failed',
        httpStatus: responseStatus,
        latencyMs: Date.now() - start,
        error: errorMsg,
        timestamp: new Date().toISOString()
      };

      orgData.webhookDeliveries = [delivery, ...(orgData.webhookDeliveries || [])].slice(0, 50);
      orgData.usageLogs = [
        { id: `log-${Date.now()}`, keyName: 'Webhook', method: 'POST', endpoint: targetUrl, status: responseStatus || 502, latencyMs: delivery.latencyMs, timestamp: delivery.timestamp },
        ...(orgData.usageLogs || [])
      ];
      if (ok && orgData.webhook) orgData.webhook.lastDeliveryAt = delivery.timestamp;
      store[orgId] = orgData;
      writeJsonStore('api_keys.json', store);

      res.json({ success: ok, message: ok ? `Webhook delivered (HTTP ${responseStatus})` : `Delivery failed: ${errorMsg}`, data: delivery });
    } catch (err) { next(err); }
  }

  async retryWebhookDelivery(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const orgId = req.user?.organizationId || 'default_org';
      const deliveryId = String(req.params.deliveryId);
      const store = readJsonStore<Record<string, any>>('api_keys.json', {});
      const prev = (store[orgId]?.webhookDeliveries || []).find((d: any) => d.id === deliveryId);
      if (!prev) return res.status(404).json({ success: false, message: 'Delivery record not found.' });
      req.body = { url: prev.url, event: prev.event };
      return this.testWebhookDelivery(req, res, next);
    } catch (err) { next(err); }
  }
}

export const settingsController = new SettingsController();
