// Three sample workflows written for this site, each of a different kind.
import leadIntake from './lead-intake.js';
import invoiceReminders from './invoice-reminders.js';
import supportTriage from './support-triage.js';

export const SAMPLES = [
  { id: 'lead-intake', title: 'Lead intake webhook', blurb: 'Webhook, CRM, Slack, a branch', workflow: leadIntake },
  { id: 'invoice-reminders', title: 'Invoice reminders', blurb: 'Schedule, database, a loop, a sub-workflow', workflow: invoiceReminders },
  { id: 'support-triage', title: 'Support triage agent', blurb: 'AI agent with a model, memory and tools', workflow: supportTriage },
];
