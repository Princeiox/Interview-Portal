import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Mail,
  Upload,
  Users,
  UserPlus,
  Download,
  Trash2,
  Eye,
  Send,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  Search,
  Sparkles,
  FileSpreadsheet
} from 'lucide-react';
import api from '@/api/axios';
import { useToast } from '@/context/ToastContext';
import ThemeToggle from '@/components/ThemeToggle';
import './SendMail.css';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STATUS_OPTIONS = [
  'All Status',
  'Applied',
  'Email sent for HR round',
  'Email sent for Tech round',
  'HR Round',
  'Candidate not appeared',
  'On Hold',
  'Offered',
  'Hired',
  'Rejected',
  'Candidate rejected the offer'
];

function deriveNameFromEmail(email) {
  const localPart = (email || '').split('@')[0] || '';
  const cleaned = localPart.replace(/[._\-+]+/g, ' ').trim();
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/\d+$/g, ''))
    .filter(Boolean)
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
  return tokens.length > 0 ? tokens.join(' ') : 'Candidate';
}

function parseCSVRows(text) {
  const cleanText = text.replace(/^\uFEFF/, '');
  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        currentCell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && next === '\n') {
        i += 1;
      }
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

function generateMeetingLink() {
  const part1 = Math.random().toString(36).substring(2, 5);
  const part2 = Math.random().toString(36).substring(2, 6);
  const part3 = Math.random().toString(36).substring(2, 5);
  return `https://meet.google.com/${part1}-${part2}-${part3}`;
}

function formatDateTimeValue(dateStr) {
  return new Date(dateStr).toLocaleString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function buildTemplate(type, dateStr, meetType, meetLnk, endDateStr = '') {
  if (type === 'Custom') {
    return {
      subject: 'Update from Eulogik Recruitment',
      body: `Dear {{name}},\n\nWe are reaching out regarding your application at Eulogik.\n\n\nBest regards,\nEulogik Recruitment Team`
    };
  }

  const formattedDate = dateStr ? formatDateTimeValue(dateStr) : '[Select a Date]';

  if (type === 'Walk-in Interview') {
    let walkinSchedule = '[Select a Date]';
    if (dateStr && endDateStr) {
      walkinSchedule = `${formatDateTimeValue(dateStr)} to ${formatDateTimeValue(endDateStr)}`;
    } else if (dateStr) {
      walkinSchedule = formatDateTimeValue(dateStr);
    } else if (endDateStr) {
      walkinSchedule = `Until ${formatDateTimeValue(endDateStr)}`;
    }

    return {
      subject: 'Walk-in Interview Invitation – Eulogik',
      body: `Dear {{name}},\n\nGreetings from Eulogik!\n\nWe are pleased to invite you for our Walk-in Interview drive for {{position}} at Eulogik.\n\nWalk-in Interview Details:\n\nDate & Time: ${walkinSchedule}\nVenue: Eulogik, 27 Noble Plaza, Zone-II, Maharana Pratap Nagar, Bhopal, Madhya Pradesh – 462011\n*Google Maps: https://maps.google.com/maps?cid=8753897592713204658\n\nImportant Instructions:\n\n1. Please bring an updated hard copy of your CV and a passport-size photo.\n2. Please report on time within the walk-in schedule.\n3. The venue is easily accessible on Google Maps – kindly avoid calling for navigation.\n4. If required, you may contact our landline number during working hours only.\n\nWe look forward to meeting you. Wish you all the very best!\n\nBest regards,\nEulogik Recruitment Team`
    };
  }

  const locationText =
    meetType === 'Google Meet'
      ? `Location: Online (Google Meet)\nMeeting Link: ${meetLnk || '[Generating Google Meet link...]'}`
      : `Location: Eulogik, 27 Noble Plaza, Zone-II, Maharana Pratap Nagar, Bhopal, Madhya Pradesh – 462011\n*Google Maps: https://maps.google.com/maps?cid=8753897592713204658`;

  const baseInstructions =
    meetType === 'Google Meet'
      ? `1. Please join the online meeting on time.\n2. If required, you may call on our landline number during working hours only.\n3. Ensure you have a stable internet connection and a working webcam/microphone.\n4. We value your and our time – ensure you join on time without fail.`
      : `1. Please report on time with your CV and a passport-size photo.\n2. If required, you may call on our landline number during working hours only.\n3. The location is easily available on Google Maps – kindly avoid calling us for navigation.\n4. We value your and our time – ensure you reach on time without fail.`;

  const baseTemplate = `Dear {{name}},\n\nCongratulations! Your interview has been scheduled with Eulogik.\n\nDetails are as follows:\n\nDate & Time: ${formattedDate}\n${locationText}\n\nImportant Instructions:\n\n${baseInstructions}\n\nWe wish you all the very best!\n\nBest regards,\nEulogik`;

  if (type === 'Tech Round') {
    return {
      subject: 'Technical Interview Scheduled – Eulogik',
      body: baseTemplate.replace(
        'Your interview has been scheduled',
        'Your technical interview has been scheduled'
      )
    };
  }
  if (type === 'HR Round') {
    return {
      subject: 'HR Interview Scheduled – Eulogik',
      body: baseTemplate.replace(
        'Your interview has been scheduled',
        'Your HR interview has been scheduled'
      )
    };
  }
  if (type === 'Rejection') {
    return {
      subject: 'Update on your application for {{position}} at Eulogik',
      body: `Dear {{name}},\n\nThank you for taking the time to interview with us for the {{position}} role and for your interest in joining our organization.\n\nWe appreciate the opportunity to learn more about your skills, experience, and career aspirations. After careful consideration of all candidates, we have decided to move forward with another applicant whose qualifications more closely match our current requirements for this position.\n\nThis decision was not easy, as we were impressed by many aspects of your profile. We encourage you to apply for future opportunities that align with your skills and experience.\n\nWe sincerely thank you for your interest in our company and the time you invested throughout the selection process. We wish you every success in your career and future endeavors.\n\nKind regards,\nEulogik`
    };
  }

  return {
    subject: 'Interview Scheduled – Eulogik',
    body: baseTemplate
  };
}

function personalizeText(text, recipient) {
  const name = recipient?.name?.trim() || deriveNameFromEmail(recipient?.email) || 'Candidate';
  const email = recipient?.email || '';
  const position = recipient?.position?.trim() || 'the position';

  return (text || '')
    .replace(/\{\{\s*(name|email|position)\s*\}\}/gi, (_, key) => {
      const k = key.toLowerCase();
      if (k === 'name') return name;
      if (k === 'email') return email;
      if (k === 'position') return position;
      return _;
    })
    .replace(/\{\s*(name|email|position)\s*\}/gi, (_, key) => {
      const k = key.toLowerCase();
      if (k === 'name') return name;
      if (k === 'email') return email;
      if (k === 'position') return position;
      return _;
    });
}

export default function SendMail() {
  const navigate = useNavigate();
  const toast = useToast();
  const bodyTextareaRef = useRef(null);

  // Portal candidates state
  const [portalCandidates, setPortalCandidates] = useState([]);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [positionFilter, setPositionFilter] = useState('All Positions');

  // Recipient source tab: 'portal' | 'csv' | 'manual'
  const [activeTab, setActiveTab] = useState('portal');

  // Unified recipient queue: [{ email, name, position, candidate_id, source }]
  const [recipients, setRecipients] = useState([]);
  const [previewEmail, setPreviewEmail] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  // Manual entry state
  const [manualEmail, setManualEmail] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualPosition, setManualPosition] = useState('');
  const [manualNameTouched, setManualNameTouched] = useState(false);

  // Compose email state
  const [templateType, setTemplateType] = useState('Walk-in Interview');
  const [interviewDate, setInterviewDate] = useState('');
  const [walkinEndDate, setWalkinEndDate] = useState('');
  const [meetingType, setMeetingType] = useState('In-Person');
  const [meetingLink, setMeetingLink] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  // Sending & results state
  const [isSending, setIsSending] = useState(false);
  const [sendSummary, setSendSummary] = useState(null);

  useEffect(() => {
    const fetchCandidates = async () => {
      try {
        setLoadingCandidates(true);
        const res = await api.get('/candidates');
        setPortalCandidates(res.data || []);
      } catch (err) {
        toast.error(err.message || 'Failed to load candidates');
      } finally {
        setLoadingCandidates(false);
      }
    };
    fetchCandidates();
  }, [toast]);

  // Keep Google Meet link generated when selected
  useEffect(() => {
    if (meetingType === 'Google Meet') {
      if (!meetingLink) {
        setMeetingLink(generateMeetingLink());
      }
    } else {
      setMeetingLink('');
    }
  }, [meetingType]);

  // Sync subject and body when template or scheduling fields change
  useEffect(() => {
    if (templateType === 'Custom') {
      if (!subject && !body) {
        const tmpl = buildTemplate('Custom', interviewDate, meetingType, meetingLink, walkinEndDate);
        setSubject(tmpl.subject);
        setBody(tmpl.body);
      }
      return;
    }
    const tmpl = buildTemplate(templateType, interviewDate, meetingType, meetingLink, walkinEndDate);
    setSubject(tmpl.subject);
    setBody(tmpl.body);
  }, [templateType, interviewDate, walkinEndDate, meetingType, meetingLink]);

  // Keep previewEmail pointing at a valid recipient when queue changes
  useEffect(() => {
    if (recipients.length === 0) {
      setPreviewEmail('');
      return;
    }
    const stillExists = recipients.some(
      (r) => r.email.toLowerCase() === previewEmail.toLowerCase()
    );
    if (!stillExists) {
      setPreviewEmail(recipients[0].email);
    }
  }, [recipients, previewEmail]);

  const portalCandidateByEmail = useMemo(() => {
    const map = new Map();
    portalCandidates.forEach((c) => {
      if (c.email) {
        map.set(c.email.trim().toLowerCase(), c);
      }
    });
    return map;
  }, [portalCandidates]);

  const positionsList = useMemo(() => {
    const set = new Set();
    portalCandidates.forEach((c) => {
      if (c.position_applied) set.add(c.position_applied);
    });
    return ['All Positions', ...Array.from(set).sort()];
  }, [portalCandidates]);

  const filteredPortalCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return portalCandidates.filter((c) => {
      const matchesSearch =
        !q ||
        c.full_name?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q) ||
        c.position_applied?.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'All Status' || c.status === statusFilter;
      const matchesPos =
        positionFilter === 'All Positions' || c.position_applied === positionFilter;
      return matchesSearch && matchesStatus && matchesPos;
    });
  }, [portalCandidates, searchQuery, statusFilter, positionFilter]);

  const selectedEmailSet = useMemo(
    () => new Set(recipients.map((r) => r.email.trim().toLowerCase())),
    [recipients]
  );

  const selectableFilteredEmails = useMemo(
    () =>
      filteredPortalCandidates
        .map((c) => (c.email || '').trim().toLowerCase())
        .filter((email) => email && EMAIL_REGEX.test(email)),
    [filteredPortalCandidates]
  );

  const allFilteredSelected =
    selectableFilteredEmails.length > 0 &&
    selectableFilteredEmails.every((email) => selectedEmailSet.has(email));

  const someFilteredSelected = selectableFilteredEmails.some((email) =>
    selectedEmailSet.has(email)
  );

  const togglePortalCandidate = (cand) => {
    const norm = (cand.email || '').trim().toLowerCase();
    if (!norm) return;

    if (selectedEmailSet.has(norm)) {
      setRecipients((prev) => prev.filter((r) => r.email.trim().toLowerCase() !== norm));
    } else {
      setRecipients((prev) => [
        ...prev,
        {
          email: cand.email.trim(),
          name: cand.full_name || deriveNameFromEmail(cand.email),
          position: cand.position_applied || '',
          candidate_id: cand.id,
          source: 'Portal'
        }
      ]);
      setPreviewEmail(cand.email.trim());
    }
  };

  const selectAllFilteredPortal = () => {
    setRecipients((prev) => {
      const existing = new Set(prev.map((r) => r.email.trim().toLowerCase()));
      const additions = [];
      filteredPortalCandidates.forEach((cand) => {
        const norm = (cand.email || '').trim().toLowerCase();
        if (norm && EMAIL_REGEX.test(norm) && !existing.has(norm)) {
          existing.add(norm);
          additions.push({
            email: cand.email.trim(),
            name: cand.full_name || deriveNameFromEmail(cand.email),
            position: cand.position_applied || '',
            candidate_id: cand.id,
            source: 'Portal'
          });
        }
      });
      return [...prev, ...additions];
    });
  };

  const unselectAllFilteredPortal = () => {
    const toRemove = new Set(selectableFilteredEmails);
    setRecipients((prev) =>
      prev.filter((r) => !toRemove.has(r.email.trim().toLowerCase()))
    );
  };

  const handleCSVFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const rows = parseCSVRows(String(event.target?.result || ''));
        if (rows.length === 0) {
          toast.warning('CSV file is empty.');
          return;
        }

        const firstRowHasEmail = rows[0].some((cell) => EMAIL_REGEX.test(cell));
        let startIndex = 0;
        let emailCol = -1;
        let nameCol = -1;
        let positionCol = -1;

        if (!firstRowHasEmail) {
          startIndex = 1;
          const headers = rows[0].map((h) => h.toLowerCase().trim());
          emailCol = headers.findIndex((h) =>
            ['email', 'e-mail', 'email address', 'email_address', 'mail', 'candidate email', 'candidate_email'].includes(h)
          );
          if (emailCol === -1) {
            emailCol = headers.findIndex((h) => h.includes('email') || h.includes('mail'));
          }
          nameCol = headers.findIndex((h) =>
            ['name', 'full name', 'full_name', 'fullname', 'candidate name', 'candidate_name'].includes(h)
          );
          if (nameCol === -1) {
            nameCol = headers.findIndex((h) => h.includes('name'));
          }
          positionCol = headers.findIndex((h) =>
            ['position', 'position_applied', 'role', 'job', 'job title'].includes(h)
          );
          if (positionCol === -1) {
            positionCol = headers.findIndex((h) => h.includes('position') || h.includes('role'));
          }
        }

        const existingEmails = new Set(recipients.map((r) => r.email.trim().toLowerCase()));
        const imported = [];
        let skippedInvalid = 0;
        let skippedDuplicate = 0;

        for (let i = startIndex; i < rows.length; i += 1) {
          const cells = rows[i];
          const rowEmails =
            emailCol >= 0
              ? [(cells[emailCol] || '').trim()]
              : cells.map((c) => c.trim()).filter((c) => EMAIL_REGEX.test(c));

          if (rowEmails.length === 0 || (emailCol >= 0 && !EMAIL_REGEX.test(rowEmails[0]))) {
            skippedInvalid += 1;
            continue;
          }

          rowEmails.forEach((rawEmail) => {
            if (!EMAIL_REGEX.test(rawEmail)) {
              skippedInvalid += 1;
              return;
            }

            const normEmail = rawEmail.toLowerCase();
            if (existingEmails.has(normEmail)) {
              skippedDuplicate += 1;
              return;
            }
            existingEmails.add(normEmail);

            const matchedCandidate = portalCandidateByEmail.get(normEmail);
            let rawName = nameCol >= 0 ? (cells[nameCol] || '').trim() : '';
            if (!rawName && firstRowHasEmail && rowEmails.length === 1) {
              const nonEmailCell = cells.find((c) => c.trim() && !EMAIL_REGEX.test(c.trim()));
              rawName = nonEmailCell ? nonEmailCell.trim() : '';
            }

            const resolvedName =
              rawName || matchedCandidate?.full_name || deriveNameFromEmail(rawEmail);

            const rawPosition = positionCol >= 0 ? (cells[positionCol] || '').trim() : '';
            const resolvedPosition =
              rawPosition || matchedCandidate?.position_applied || '';

            imported.push({
              email: rawEmail,
              name: resolvedName,
              position: resolvedPosition,
              candidate_id: matchedCandidate?.id || null,
              source: 'CSV'
            });
          });
        }

        if (imported.length === 0) {
          toast.warning(
            skippedDuplicate > 0
              ? 'All valid emails in the CSV are already in your recipient list.'
              : 'No valid email addresses found in the CSV file.'
          );
          return;
        }

        setRecipients((prev) => [...prev, ...imported]);
        setPreviewEmail(imported[0].email);
        const extras = [];
        if (skippedDuplicate > 0) extras.push(`${skippedDuplicate} duplicate(s) skipped`);
        if (skippedInvalid > 0) extras.push(`${skippedInvalid} invalid row(s) skipped`);
        toast.success(
          `Added ${imported.length} recipient${imported.length > 1 ? 's' : ''} from CSV${
            extras.length ? ` (${extras.join(', ')})` : ''
          }.`
        );
      } catch (err) {
        toast.error('Failed to parse CSV: ' + (err.message || err));
      }
    };
    reader.readAsText(file);
  };

  const handleDownloadSampleCSV = () => {
    const csvContent =
      'Email\n' +
      'alice.johnson@example.com\n' +
      'bob.smith@example.com\n' +
      'rahul.sharma@example.com\n';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sample_candidate_emails.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleManualEmailChange = (val) => {
    setManualEmail(val);
    if (!manualNameTouched) {
      const trimmed = val.trim().toLowerCase();
      if (!trimmed) {
        setManualName('');
      } else {
        const matched = portalCandidateByEmail.get(trimmed);
        setManualName(matched?.full_name || deriveNameFromEmail(trimmed));
      }
    }
  };

  const handleManualNameChange = (val) => {
    setManualName(val);
    setManualNameTouched(val.trim().length > 0);
  };

  const handleAddManualRecipient = (e) => {
    e.preventDefault();
    const email = manualEmail.trim();
    if (!EMAIL_REGEX.test(email)) {
      toast.warning('Please enter a valid email address.');
      return;
    }
    const norm = email.toLowerCase();
    if (selectedEmailSet.has(norm)) {
      toast.warning('This email is already in your recipient list.');
      return;
    }
    const matched = portalCandidateByEmail.get(norm);
    const resolvedName =
      manualName.trim() || matched?.full_name || deriveNameFromEmail(email);
    const resolvedPosition =
      manualPosition.trim() || matched?.position_applied || '';

    setRecipients((prev) => [
      ...prev,
      {
        email,
        name: resolvedName,
        position: resolvedPosition,
        candidate_id: matched?.id || null,
        source: 'Manual'
      }
    ]);
    setPreviewEmail(email);
    setManualEmail('');
    setManualName('');
    setManualPosition('');
    setManualNameTouched(false);
  };

  const updateRecipientName = (emailToUpdate, newName) => {
    const norm = emailToUpdate.toLowerCase();
    setRecipients((prev) =>
      prev.map((r) =>
        r.email.toLowerCase() === norm ? { ...r, name: newName } : r
      )
    );
  };

  const removeRecipient = (emailToRemove) => {
    const norm = emailToRemove.toLowerCase();
    setRecipients((prev) => prev.filter((r) => r.email.toLowerCase() !== norm));
  };

  const insertTokenIntoBody = (token) => {
    const el = bodyTextareaRef.current;
    if (!el) {
      setBody((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const updated = body.slice(0, start) + token + body.slice(end);
    setBody(updated);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  };

  const activePreviewRecipient = useMemo(() => {
    if (recipients.length === 0) {
      return {
        email: 'alice.johnson@example.com',
        name: 'Alice Johnson',
        position: 'Software Engineer'
      };
    }
    return (
      recipients.find((r) => r.email.toLowerCase() === previewEmail.toLowerCase()) ||
      recipients[0]
    );
  }, [recipients, previewEmail]);

  const previewSubject = useMemo(
    () => personalizeText(subject, activePreviewRecipient),
    [subject, activePreviewRecipient]
  );

  const previewBody = useMemo(
    () => personalizeText(body, activePreviewRecipient),
    [body, activePreviewRecipient]
  );

  const handleSendBulk = async (e) => {
    e.preventDefault();
    if (recipients.length === 0) {
      toast.warning('Please select or upload at least one recipient.');
      return;
    }
    if (!subject.trim() || !body.trim()) {
      toast.warning('Subject and message body are required.');
      return;
    }

    setIsSending(true);
    setSendSummary(null);
    try {
      const payload = {
        recipients: recipients.map((r) => ({
          email: r.email,
          name: r.name?.trim() || deriveNameFromEmail(r.email),
          position: r.position?.trim() || null,
          candidate_id: r.candidate_id || null
        })),
        subject,
        body,
        template_type: templateType === 'Custom' ? null : templateType,
        interview_date:
          templateType !== 'Rejection' && templateType !== 'Custom' && interviewDate
            ? new Date(interviewDate).toISOString()
            : null,
        meeting_link:
          templateType !== 'Rejection' &&
          templateType !== 'Custom' &&
          meetingType === 'Google Meet'
            ? meetingLink
            : null
      };

      const res = await api.post('/candidates/bulk-send-email', payload);
      const data = res.data;
      setSendSummary(data);

      if (data.sent_count === data.total) {
        toast.success(`Email sent successfully to all ${data.sent_count} candidate(s)!`);
      } else if (data.sent_count > 0) {
        toast.warning(
          `Sent ${data.sent_count}/${data.total} emails (${data.fallback_count} logged, ${data.failed_count} failed).`
        );
      } else if (data.fallback_count > 0) {
        toast.info(
          `SMTP unavailable: ${data.fallback_count} email(s) logged to server console.`
        );
      } else {
        toast.error('Failed to send emails. Please check the delivery summary.');
      }
    } catch (err) {
      toast.error(err.message || 'Failed to send bulk emails');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="send-mail-page">
      <header className="send-mail-header">
        <div className="send-mail-header-content">
          <div className="send-mail-header-left">
            <button className="icon-btn" onClick={() => navigate('/home')} title="Back to Home">
              <ArrowLeft size={20} />
            </button>
            <div>
              <h1 className="send-mail-title">Send Mail to Candidates</h1>
              <p className="send-mail-subtitle">
                Bulk outreach for walk-in interviews &amp; candidate calls — select portal candidates or upload an external CSV
              </p>
            </div>
          </div>
          <div className="send-mail-header-actions">
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="send-mail-gradient-bar" />

      <main className="send-mail-main stagger-children">
        {sendSummary && (
          <div className="card send-summary-card">
            <div className="send-mail-card-header">
              <h2 className="send-mail-section-title">
                {sendSummary.failed_count === 0 ? (
                  <CheckCircle size={18} style={{ color: 'var(--color-success)' }} />
                ) : (
                  <AlertCircle size={18} style={{ color: 'var(--color-warning)' }} />
                )}
                Bulk Delivery Report
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setSendSummary(null)}
              >
                Dismiss
              </button>
            </div>
            <div className="send-summary-stats">
              <span>Total: {sendSummary.total}</span>
              <span style={{ color: 'var(--color-success)' }}>Sent: {sendSummary.sent_count}</span>
              {sendSummary.fallback_count > 0 && (
                <span style={{ color: 'var(--color-warning)' }}>
                  Console Logged: {sendSummary.fallback_count}
                </span>
              )}
              {sendSummary.failed_count > 0 && (
                <span style={{ color: 'var(--color-error)' }}>
                  Failed: {sendSummary.failed_count}
                </span>
              )}
            </div>
            <div className="send-summary-table-wrap">
              <table className="send-summary-table">
                <thead>
                  <tr>
                    <th>Candidate Name</th>
                    <th>Email</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sendSummary.results.map((res, idx) => (
                    <tr key={`${res.email}-${idx}`}>
                      <td>{res.name}</td>
                      <td>{res.email}</td>
                      <td>
                        {res.status === 'sent'
                          ? 'Sent'
                          : res.status === 'logged_fallback'
                          ? 'Logged to Console (SMTP fallback)'
                          : `Failed${res.detail ? `: ${res.detail}` : ''}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="send-mail-grid">
          {/* LEFT COLUMN: Recipients Selection & CSV Upload */}
          <div className="card send-mail-card">
            <div className="send-mail-card-header">
              <h2 className="send-mail-section-title">
                <Users size={18} />
                Select Recipients
                <span className="recipient-count-pill">{recipients.length} selected</span>
              </h2>
              {recipients.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setRecipients([])}
                >
                  Clear All
                </button>
              )}
            </div>

            <div className="source-tabs">
              <button
                type="button"
                className={`source-tab-btn ${activeTab === 'portal' ? 'active' : ''}`}
                onClick={() => setActiveTab('portal')}
              >
                <Users size={15} /> Portal Candidates
              </button>
              <button
                type="button"
                className={`source-tab-btn ${activeTab === 'csv' ? 'active' : ''}`}
                onClick={() => setActiveTab('csv')}
              >
                <FileSpreadsheet size={15} /> Upload CSV
              </button>
              <button
                type="button"
                className={`source-tab-btn ${activeTab === 'manual' ? 'active' : ''}`}
                onClick={() => setActiveTab('manual')}
              >
                <UserPlus size={15} /> Add Email
              </button>
            </div>

            {activeTab === 'portal' && (
              <>
                <div className="portal-filters">
                  <div style={{ position: 'relative' }}>
                    <Search
                      size={15}
                      style={{
                        position: 'absolute',
                        left: 12,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--color-text-muted)'
                      }}
                    />
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Search candidates by name, email, or position..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      style={{ paddingLeft: 36 }}
                    />
                  </div>
                  <div className="portal-filter-row">
                    <select
                      className="form-input"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <select
                      className="form-input"
                      value={positionFilter}
                      onChange={(e) => setPositionFilter(e.target.value)}
                    >
                      {positionsList.map((pos) => (
                        <option key={pos} value={pos}>
                          {pos}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="portal-select-bar">
                  <span>{filteredPortalCandidates.length} candidate(s) shown</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {someFilteredSelected && !allFilteredSelected && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={unselectAllFilteredPortal}
                      >
                        Unselect Shown
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={
                        allFilteredSelected ? unselectAllFilteredPortal : selectAllFilteredPortal
                      }
                      disabled={selectableFilteredEmails.length === 0}
                    >
                      {allFilteredSelected ? 'Unselect All Shown' : 'Select All Shown'}
                    </button>
                  </div>
                </div>

                <div className="portal-candidate-list">
                  {loadingCandidates ? (
                    <div className="empty-state-box">Loading candidates...</div>
                  ) : filteredPortalCandidates.length === 0 ? (
                    <div className="empty-state-box">No matching candidates found.</div>
                  ) : (
                    filteredPortalCandidates.map((cand) => {
                      const isChecked = selectedEmailSet.has(
                        (cand.email || '').trim().toLowerCase()
                      );
                      return (
                        <label
                          key={cand.id}
                          className={`portal-candidate-item ${isChecked ? 'selected' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => togglePortalCandidate(cand)}
                          />
                          <div className="portal-candidate-info">
                            <div className="portal-candidate-name">{cand.full_name}</div>
                            <div className="portal-candidate-meta">
                              {cand.email} • {cand.position_applied}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {activeTab === 'csv' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                    Upload a CSV with only candidate <strong>Email</strong> addresses (with or without an <code>Email</code> header)
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={handleDownloadSampleCSV}
                  >
                    <Download size={14} /> Sample CSV
                  </button>
                </div>

                <div
                  className={`csv-upload-zone ${isDragOver ? 'drag-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    const droppedFile = e.dataTransfer.files?.[0];
                    handleCSVFile(droppedFile);
                  }}
                >
                  <input
                    id="bulk-mail-csv-input"
                    type="file"
                    accept=".csv,.txt"
                    className="csv-file-input"
                    onChange={(e) => {
                      handleCSVFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <Upload size={26} style={{ color: 'var(--color-primary)' }} />
                  <span className="csv-upload-title">
                    Click to choose an emails CSV file or drag &amp; drop here
                  </span>
                  <span className="csv-upload-hint">
                    Just put candidate emails in the CSV — names are automatically matched from portal candidates or derived from each email address.
                  </span>
                </div>
              </>
            )}

            {activeTab === 'manual' && (
              <form onSubmit={handleAddManualRecipient} className="manual-add-form">
                <div className="manual-add-grid">
                  <div className="form-group">
                    <label className="form-label">Candidate Email*</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="e.g. john.doe@example.com"
                      value={manualEmail}
                      onChange={(e) => handleManualEmailChange(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Candidate Name (auto-updates from email)</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Auto-filled from email"
                      value={manualName}
                      onChange={(e) => handleManualNameChange(e.target.value)}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Position (Optional)</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Full Stack Developer"
                    value={manualPosition}
                    onChange={(e) => setManualPosition(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary">
                  <UserPlus size={16} /> Add to Recipient List
                </button>
              </form>
            )}

            {/* Active Recipients Queue */}
            <div className="recipients-queue">
              <div className="send-mail-card-header">
                <span style={{ fontSize: '0.875rem', fontWeight: 700 }}>
                  Recipient Queue ({recipients.length})
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                  Edit names inline or click <Eye size={12} style={{ verticalAlign: 'middle' }} /> to preview
                </span>
              </div>

              {recipients.length === 0 ? (
                <div className="empty-state-box">
                  No recipients added yet. Select candidates above or upload a CSV file.
                </div>
              ) : (
                <div className="recipients-queue-list">
                  {recipients.map((rec) => {
                    const isPreviewing =
                      activePreviewRecipient?.email.toLowerCase() === rec.email.toLowerCase();
                    return (
                      <div
                        key={rec.email}
                        className={`recipient-row ${isPreviewing ? 'previewing' : ''}`}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="recipient-row-email" title={rec.email}>
                            {rec.email}
                          </div>
                          <span className="recipient-source-tag">
                            {rec.source}
                            {rec.position ? ` • ${rec.position}` : ''}
                          </span>
                        </div>
                        <input
                          type="text"
                          className="recipient-name-input"
                          value={rec.name}
                          onChange={(e) => updateRecipientName(rec.email, e.target.value)}
                          aria-label={`Candidate name for ${rec.email}`}
                          placeholder="Candidate Name"
                        />
                        <div className="recipient-row-actions">
                          <button
                            type="button"
                            className={`icon-btn-sm ${isPreviewing ? 'active' : ''}`}
                            onClick={() => setPreviewEmail(rec.email)}
                            title="Preview email for this candidate"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn-sm danger"
                            onClick={() => removeRecipient(rec.email)}
                            title="Remove recipient"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Compose & Live Personalized Preview */}
          <div className="card send-mail-card">
            <div className="send-mail-card-header">
              <h2 className="send-mail-section-title">
                <Mail size={18} />
                Compose &amp; Personalize Email
              </h2>
            </div>

            <form onSubmit={handleSendBulk} className="compose-form">
              <div className="form-group">
                <label className="form-label">Email Template</label>
                <select
                  className="form-input"
                  value={templateType}
                  onChange={(e) => setTemplateType(e.target.value)}
                >
                  <option value="Walk-in Interview">Walk-in Interview (Bulk Call)</option>
                  <option value="Default">Default Invitation</option>
                  <option value="Tech Round">Technical Interview</option>
                  <option value="HR Round">HR Interview</option>
                  <option value="Rejection">Rejection</option>
                  <option value="Custom">Custom Email</option>
                </select>
              </div>

              {templateType !== 'Rejection' && templateType !== 'Custom' && (
                <>
                  <div className="compose-two-col">
                    <div className="form-group">
                      <label className="form-label">
                        {templateType === 'Walk-in Interview'
                          ? 'From Date & Time (Optional)'
                          : 'Interview Date & Time (Optional)'}
                      </label>
                      <input
                        type="datetime-local"
                        className="form-input"
                        value={interviewDate}
                        onChange={(e) => setInterviewDate(e.target.value)}
                      />
                    </div>
                    {templateType === 'Walk-in Interview' ? (
                      <div className="form-group">
                        <label className="form-label">To Date &amp; Time (Optional)</label>
                        <input
                          type="datetime-local"
                          className="form-input"
                          value={walkinEndDate}
                          min={interviewDate || undefined}
                          onChange={(e) => setWalkinEndDate(e.target.value)}
                        />
                      </div>
                    ) : (
                      <div className="form-group">
                        <label className="form-label">Meeting Type</label>
                        <select
                          className="form-input"
                          value={meetingType}
                          onChange={(e) => setMeetingType(e.target.value)}
                        >
                          <option value="In-Person">In-Person (Office)</option>
                          <option value="Google Meet">Online (Google Meet)</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {templateType !== 'Walk-in Interview' && meetingType === 'Google Meet' && (
                    <div className="form-group">
                      <label className="form-label">Google Meet Link</label>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          required
                          type="url"
                          className="form-input"
                          value={meetingLink}
                          onChange={(e) => setMeetingLink(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setMeetingLink(generateMeetingLink())}
                          title="Regenerate link"
                        >
                          <RefreshCw size={16} />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="form-group">
                <label className="form-label">Subject</label>
                <input
                  required
                  type="text"
                  className="form-input"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Email subject (supports {{name}} and {{position}})"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Message Body</label>
                <textarea
                  ref={bodyTextareaRef}
                  required
                  rows={8}
                  className="form-textarea"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  style={{ width: '100%' }}
                />
                <div className="token-toolbar">
                  <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                    Dynamic placeholders:
                  </span>
                  <button
                    type="button"
                    className="token-chip"
                    onClick={() => insertTokenIntoBody('{{name}}')}
                  >
                    + {'{{name}}'}
                  </button>
                  <button
                    type="button"
                    className="token-chip"
                    onClick={() => insertTokenIntoBody('{{email}}')}
                  >
                    + {'{{email}}'}
                  </button>
                  <button
                    type="button"
                    className="token-chip"
                    onClick={() => insertTokenIntoBody('{{position}}')}
                  >
                    + {'{{position}}'}
                  </button>
                </div>
              </div>

              {/* Live Per-Email Preview */}
              <div className="preview-box">
                <div className="preview-header">
                  <span className="preview-title">
                    <Sparkles size={15} /> Live Personalized Preview
                  </span>
                  {recipients.length > 0 ? (
                    <select
                      className="form-input"
                      style={{ width: 'auto', minWidth: 220, padding: '6px 10px', fontSize: '0.8125rem' }}
                      value={activePreviewRecipient?.email || ''}
                      onChange={(e) => setPreviewEmail(e.target.value)}
                      aria-label="Preview email for recipient"
                    >
                      {recipients.map((r) => (
                        <option key={r.email} value={r.email}>
                          {r.name || 'Candidate'} ({r.email})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                      Sample: Alice Johnson (alice.johnson@example.com)
                    </span>
                  )}
                </div>
                <div className="preview-subject">Subject: {previewSubject}</div>
                <div className="preview-body">{previewBody}</div>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={isSending || recipients.length === 0}
                style={{ padding: '12px' }}
              >
                <Send size={16} />
                {isSending
                  ? `Sending to ${recipients.length} Candidate(s)...`
                  : `Send Email to ${recipients.length || 0} Candidate${recipients.length === 1 ? '' : 's'}`}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
