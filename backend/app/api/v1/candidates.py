"""
Candidates API v1
Handles candidate applications, listing, updates, and filtering.
Includes support for file uploads (CVs and Photos) using multipart form data.
"""
import os
import re
import uuid
import json
import logging
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import Optional, List
from app import models, schemas
from app.db.database import get_db
from app.api.deps import get_current_active_user, get_admin_user
from app.core.config import settings
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import asyncio

logger = logging.getLogger(__name__)


def _build_mime_message(to_email: str, subject: str, body: str) -> MIMEMultipart:
    """Build a plain-text MIME email message."""
    msg = MIMEMultipart()
    msg['From'] = settings.FROM_EMAIL
    msg['To'] = to_email
    msg['Subject'] = subject
    msg.attach(MIMEText(body, 'plain'))
    return msg


def _log_fallback_email(to_email: str, subject: str, body: str) -> None:
    """Print email payload to server console with ASCII-safe encoding when SMTP fails."""
    safe_subject = subject.encode('ascii', errors='backslashreplace').decode('ascii')
    safe_body = body.encode('ascii', errors='backslashreplace').decode('ascii')
    print("\n" + "=" * 80)
    print("[FALLBACK EMAIL LOG - SMTP FAILED]")
    print(f"To: {to_email}")
    print(f"Subject: {safe_subject}")
    print(f"Body:\n{safe_body}")
    print("=" * 80 + "\n")


def _derive_name_from_email(email: str) -> str:
    """Derive a human-readable display name from the local part of an email address."""
    local_part = (email or "").split("@", 1)[0]
    cleaned = re.sub(r"[._\-+]+", " ", local_part)
    tokens = []
    for raw_token in cleaned.split():
        # Strip trailing digits (e.g. john.doe99 -> john doe), keep token if non-empty
        stripped = re.sub(r"\d+$", "", raw_token)
        if stripped:
            tokens.append(stripped.capitalize())
    return " ".join(tokens) if tokens else "Candidate"


def _personalize_text(text: str, name: str, email: str, position: str) -> str:
    """Substitute {{name}}, {{email}}, and {{position}} placeholders (and single-brace variants)."""
    replacements = {
        "name": name or "Candidate",
        "email": email or "",
        "position": position or "the position",
    }

    def _replace_token(match: re.Match) -> str:
        key = match.group(1).lower()
        return replacements.get(key, match.group(0))

    text = re.sub(r"\{\{\s*(name|email|position)\s*\}\}", _replace_token, text, flags=re.IGNORECASE)
    text = re.sub(r"\{\s*(name|email|position)\s*\}", _replace_token, text, flags=re.IGNORECASE)
    return text


async def send_email_async(to_email: str, subject: str, body: str):
    def _send():
        if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASSWORD:
            raise ValueError("SMTP credentials not configured in environment.")

        msg = _build_mime_message(to_email, subject, body)
        server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT)
        server.starttls()
        server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.send_message(msg)
        server.quit()

    await asyncio.to_thread(_send)


async def send_bulk_emails_async(messages: List[tuple]) -> List[tuple]:
    """Send multiple (to_email, subject, body) tuples reusing one SMTP connection when possible."""
    def _send_all():
        if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASSWORD:
            raise ValueError("SMTP credentials not configured in environment.")

        results = []
        server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT)
        try:
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            for to_email, subject, body in messages:
                try:
                    msg = _build_mime_message(to_email, subject, body)
                    server.send_message(msg)
                    results.append(("sent", None))
                except Exception as exc:
                    results.append(("failed", str(exc)))
        finally:
            try:
                server.quit()
            except Exception:
                pass
        return results

    try:
        return await asyncio.to_thread(_send_all)
    except Exception as exc:
        logger.warning(f"Bulk SMTP connection failed: {str(exc)}. Falling back to console printing.")
        for to_email, subject, body in messages:
            _log_fallback_email(to_email, subject, body)
        return [("logged_fallback", str(exc)) for _ in messages]

router = APIRouter()

# Directories for storing file uploads
UPLOAD_DIR = settings.UPLOAD_DIR
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(os.path.join(UPLOAD_DIR, "photos"), exist_ok=True)
os.makedirs(os.path.join(UPLOAD_DIR, "cvs"), exist_ok=True)


def _save_file(file: UploadFile, sub_dir: str) -> str:
    """
    Saves an uploaded file with a unique UUID-based filename.
    Returns the public relative URL for the stored file.
    """
    ext = os.path.splitext(file.filename)[1]
    unique_name = f"{uuid.uuid4().hex}{ext}"
    path = os.path.join(UPLOAD_DIR, sub_dir, unique_name)
    with open(path, "wb") as f:
        f.write(file.file.read())
    return f"/uploads/{sub_dir}/{unique_name}"


@router.put("/{candidate_id}", response_model=schemas.CandidateResponse)
async def update_candidate(
    candidate_id: int,
    full_name: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    phone: Optional[str] = Form(None),
    position_applied: Optional[str] = Form(None),
    date_of_birth: Optional[str] = Form(None),
    gender: Optional[str] = Form(None),
    marital_status: Optional[str] = Form(None),
    nationality: Optional[str] = Form(None),
    current_address: Optional[str] = Form(None),
    current_city: Optional[str] = Form(None),
    current_state: Optional[str] = Form(None),
    current_zip: Optional[str] = Form(None),
    permanent_address: Optional[str] = Form(None),
    permanent_city: Optional[str] = Form(None),
    permanent_state: Optional[str] = Form(None),
    permanent_zip: Optional[str] = Form(None),
    department: Optional[str] = Form(None),
    expected_ctc: Optional[str] = Form(None),
    current_ctc: Optional[str] = Form(None),
    experience_years: Optional[int] = Form(None),
    experience_months: Optional[int] = Form(None),
    notice_period: Optional[str] = Form(None),
    earliest_join_date: Optional[str] = Form(None),
    education: Optional[str] = Form(None),
    work_experience: Optional[str] = Form(None),
    skills: Optional[str] = Form(None),
    languages: Optional[str] = Form(None),
    references: Optional[str] = Form(None),
    statement_of_purpose: Optional[str] = Form(None),
    hobbies: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    cv: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Update an existing candidate's details.
    Handles multipart form data for file updates and JSON string parsing for list fields.
    """
    from datetime import date as date_type

    candidate = db.query(models.Candidate).filter(models.Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    # Update basic fields if provided
    if full_name is not None: candidate.full_name = full_name
    if email is not None: candidate.email = email
    if phone is not None: candidate.phone = phone
    if position_applied is not None: candidate.position_applied = position_applied
    if gender is not None: candidate.gender = gender
    if marital_status is not None: candidate.marital_status = marital_status
    if nationality is not None: candidate.nationality = nationality
    if current_address is not None: candidate.current_address = current_address
    if current_city is not None: candidate.current_city = current_city
    if current_state is not None: candidate.current_state = current_state
    if current_zip is not None: candidate.current_zip = current_zip
    if permanent_address is not None: candidate.permanent_address = permanent_address
    if permanent_city is not None: candidate.permanent_city = permanent_city
    if permanent_state is not None: candidate.permanent_state = permanent_state
    if permanent_zip is not None: candidate.permanent_zip = permanent_zip
    if department is not None: candidate.department = department
    if expected_ctc is not None: candidate.expected_ctc = expected_ctc
    if current_ctc is not None: candidate.current_ctc = current_ctc
    if experience_years is not None: candidate.experience_years = experience_years
    if experience_months is not None: candidate.experience_months = experience_months
    if notice_period is not None: candidate.notice_period = notice_period
    if statement_of_purpose is not None: candidate.statement_of_purpose = statement_of_purpose
    if hobbies is not None: candidate.hobbies = hobbies

    # Handle file updates
    if photo:
        candidate.photo_url = _save_file(photo, "photos")
    if cv:
        candidate.cv_url = _save_file(cv, "cvs")

    # Date parsing
    if date_of_birth:
        try:
            candidate.date_of_birth = date_type.fromisoformat(date_of_birth)
        except ValueError:
            pass
    
    if earliest_join_date:
        try:
            candidate.earliest_join_date = date_type.fromisoformat(earliest_join_date)
        except ValueError:
            pass

    # JSON parsing for structured fields
    if education is not None:
        try:
            candidate.education = json.loads(education)
        except json.JSONDecodeError:
            pass
            
    if work_experience is not None:
        try:
            candidate.work_experience = json.loads(work_experience)
        except json.JSONDecodeError:
            pass
            
    if skills is not None:
        try:
            candidate.skills = json.loads(skills)
        except json.JSONDecodeError:
            pass
            
    if languages is not None:
        try:
            candidate.languages = json.loads(languages)
        except json.JSONDecodeError:
            pass
            
    if references is not None:
        try:
            candidate.references = json.loads(references)
        except json.JSONDecodeError:
            pass

    db.commit()
    db.refresh(candidate)
    return candidate



@router.post("/apply", response_model=schemas.CandidateResponse)
async def apply(
    full_name: str = Form(...),
    email: str = Form(...),
    phone: str = Form(...),
    position_applied: str = Form(...),
    date_of_birth: Optional[str] = Form(None),
    gender: Optional[str] = Form(None),
    marital_status: Optional[str] = Form(None),
    nationality: Optional[str] = Form(None),
    current_address: Optional[str] = Form(None),
    current_city: Optional[str] = Form(None),
    current_state: Optional[str] = Form(None),
    current_zip: Optional[str] = Form(None),
    permanent_address: Optional[str] = Form(None),
    permanent_city: Optional[str] = Form(None),
    permanent_state: Optional[str] = Form(None),
    permanent_zip: Optional[str] = Form(None),
    department: Optional[str] = Form(None),
    expected_ctc: Optional[str] = Form(None),
    current_ctc: Optional[str] = Form(None),
    experience_years: int = Form(0),
    experience_months: int = Form(0),
    notice_period: Optional[str] = Form(None),
    earliest_join_date: Optional[str] = Form(None),
    education: Optional[str] = Form(None),
    work_experience: Optional[str] = Form(None),
    skills: Optional[str] = Form(None),
    languages: Optional[str] = Form(None),
    references: Optional[str] = Form(None),
    statement_of_purpose: Optional[str] = Form(None),
    hobbies: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    cv: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
):
    """
    Submit a new candidate application.
    This is a public endpoint used by candidates to apply for a position.
    """
    from datetime import date as date_type, datetime, timedelta, timezone

    def normalize_email(e_val: str) -> str:
        return e_val.strip().lower()

    def normalize_phone(p_val: str) -> str:
        digits = "".join(c for c in p_val if c.isdigit())
        return digits[-10:] if len(digits) >= 10 else digits

    email_norm = normalize_email(email)
    phone_norm = normalize_phone(phone)
    one_month_ago = datetime.now(timezone.utc) - timedelta(days=30)

    # Fetch candidates applied in the last 1 month
    recent_candidates = db.query(models.Candidate).filter(
        models.Candidate.applied_at >= one_month_ago
    ).all()

    for cand in recent_candidates:
        if (cand.email and normalize_email(cand.email) == email_norm) or \
           (cand.phone and normalize_phone(cand.phone) == phone_norm):
            raise HTTPException(
                status_code=400,
                detail="We already have your application with us. Please try again after 1 month."
            )

    # Handle file uploads if provided
    photo_url = None
    cv_url = None
    if photo:
        photo_url = _save_file(photo, "photos")
    if cv:
        cv_url = _save_file(cv, "cvs")

    # Date parsing logic
    parsed_dob = None
    if date_of_birth:
        try:
            parsed_dob = date_type.fromisoformat(date_of_birth)
        except ValueError:
            parsed_dob = None

    parsed_join = None
    if earliest_join_date:
        try:
            parsed_join = date_type.fromisoformat(earliest_join_date)
        except ValueError:
            parsed_join = None

    # Instantiate the candidate model
    candidate = models.Candidate(
        full_name=full_name,
        email=email,
        phone=phone,
        position_applied=position_applied,
        date_of_birth=parsed_dob,
        gender=gender,
        marital_status=marital_status,
        nationality=nationality,
        current_address=current_address,
        current_city=current_city,
        current_state=current_state,
        current_zip=current_zip,
        permanent_address=permanent_address,
        permanent_city=permanent_city,
        permanent_state=permanent_state,
        permanent_zip=permanent_zip,
        department=department,
        expected_ctc=expected_ctc,
        current_ctc=current_ctc,
        experience_years=experience_years,
        experience_months=experience_months,
        notice_period=notice_period,
        earliest_join_date=parsed_join,
        education=json.loads(education) if education else None,
        work_experience=json.loads(work_experience) if work_experience else None,
        skills=json.loads(skills) if skills else None,
        languages=json.loads(languages) if languages else None,
        references=json.loads(references) if references else None,
        statement_of_purpose=statement_of_purpose,
        hobbies=hobbies,
        photo_url=photo_url,
        cv_url=cv_url,
        status=models.CandidateStatus.APPLIED,
    )
    
    db.add(candidate)
    db.commit()
    db.refresh(candidate)
    return candidate


@router.get("", response_model=List[schemas.CandidateResponse])
def list_candidates(
    search: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    position: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Retrieve a list of candidates with optional search and filtering.
    Requires authentication.
    """
    from sqlalchemy.orm import selectinload
    q = db.query(models.Candidate).options(
        selectinload(models.Candidate.assessments).selectinload(models.Assessment.interviewer),
        selectinload(models.Candidate.interviewer)
    ).order_by(models.Candidate.applied_at.desc())

    # Text search across name, email, and position
    if search:
        pattern = f"%{search}%"
        q = q.filter(
            (models.Candidate.full_name.ilike(pattern))
            | (models.Candidate.email.ilike(pattern))
            | (models.Candidate.position_applied.ilike(pattern))
        )

    # Status filter (exact match)
    if status and status != "All Status":
        q = q.filter(models.Candidate.status == status)

    # Position filter (exact match)
    if position and position != "All Positions":
        q = q.filter(models.Candidate.position_applied == position)

    return q.all()


@router.get("/positions", response_model=List[str])
def list_positions(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Returns a distinct list of all positions applied for by candidates.
    Used to populate filter dropdowns in the UI.
    """
    rows = db.query(models.Candidate.position_applied).distinct().all()
    return [r[0] for r in rows if r[0]]


@router.get("/{candidate_id}", response_model=schemas.CandidateResponse)
def get_candidate(
    candidate_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Fetch full details for a specific candidate by their unique ID.
    Includes related assessments.
    """
    candidate = db.query(models.Candidate).filter(models.Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
    return candidate


@router.patch("/{candidate_id}/status", response_model=schemas.CandidateResponse)
def update_candidate_status(
    candidate_id: int,
    status: schemas.CandidateUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Update only the pipeline status of a candidate (e.g., from Applied to Screening).
    """
    candidate = db.query(models.Candidate).filter(models.Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
    
    if status.status:
        candidate.status = status.status
    
    db.commit()
    db.refresh(candidate)
    return candidate


@router.patch("/{candidate_id}/assign", response_model=schemas.CandidateResponse)
def assign_candidate(
    candidate_id: int,
    interviewer_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Assign a candidate to a specific interviewer.
    """
    candidate = db.query(models.Candidate).filter(models.Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
    
    if interviewer_id is not None:
        if interviewer_id == 0:
            candidate.interviewer_id = None
        else:
            # Check if interviewer exists
            interviewer = db.query(models.User).filter(models.User.id == interviewer_id).first()
            if not interviewer:
                raise HTTPException(status_code=404, detail="Interviewer not found")
            candidate.interviewer_id = interviewer_id
    else:
        candidate.interviewer_id = None
        
    db.commit()
    db.refresh(candidate)
    return candidate


@router.delete("/{candidate_id}")
def delete_candidate(
    candidate_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_admin_user),
):
    """
    Permanently delete a candidate record and their associated assessments.
    """
    candidate = db.query(models.Candidate).filter(models.Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
    
    db.delete(candidate)
    db.commit()
    return {"detail": "Candidate deleted"}

@router.post("/bulk-send-email", response_model=schemas.BulkEmailResponse)
async def bulk_send_email(
    request: schemas.BulkEmailRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Send personalized emails to multiple candidates and/or externally uploaded CSV email recipients.
    Resolves candidate names from provided names, matching DB candidates, or email addresses.
    """
    if not request.recipients:
        raise HTTPException(status_code=400, detail="At least one recipient is required.")
    if not request.subject.strip() or not request.body.strip():
        raise HTTPException(status_code=400, detail="Subject and body cannot be empty.")

    # Deduplicate recipients by normalized email while preserving order
    unique_recipients = []
    seen_emails = set()
    for rec in request.recipients:
        norm_email = rec.email.strip().lower()
        if norm_email in seen_emails:
            continue
        seen_emails.add(norm_email)
        unique_recipients.append(rec)

    # Preload matching DB candidates in a single query for name/position resolution & status updates
    db_candidates_by_email = {}
    db_candidates_by_id = {}
    matched_candidates = db.query(models.Candidate).filter(
        func.lower(models.Candidate.email).in_(list(seen_emails))
    ).all()
    for cand in matched_candidates:
        if cand.email:
            db_candidates_by_email[cand.email.strip().lower()] = cand
        db_candidates_by_id[cand.id] = cand

    candidate_ids = [rec.candidate_id for rec in unique_recipients if rec.candidate_id is not None]
    if candidate_ids:
        for cand in db.query(models.Candidate).filter(models.Candidate.id.in_(candidate_ids)).all():
            db_candidates_by_id[cand.id] = cand
            if cand.email:
                db_candidates_by_email.setdefault(cand.email.strip().lower(), cand)

    prepared = []
    for rec in unique_recipients:
        norm_email = rec.email.strip().lower()
        cand = db_candidates_by_id.get(rec.candidate_id) if rec.candidate_id else None
        if not cand:
            cand = db_candidates_by_email.get(norm_email)

        resolved_name = (rec.name or "").strip()
        if not resolved_name:
            resolved_name = cand.full_name if (cand and cand.full_name) else _derive_name_from_email(rec.email)

        resolved_position = (rec.position or "").strip()
        if not resolved_position:
            resolved_position = cand.position_applied if (cand and cand.position_applied) else "the position"

        personalized_subject = _personalize_text(request.subject, resolved_name, rec.email, resolved_position)
        personalized_body = _personalize_text(request.body, resolved_name, rec.email, resolved_position)
        prepared.append((rec.email, resolved_name, cand, personalized_subject, personalized_body))

    outcomes = await send_bulk_emails_async(
        [(email, subj, body) for email, _, _, subj, body in prepared]
    )

    results = []
    sent_count = 0
    fallback_count = 0
    failed_count = 0

    for (email, resolved_name, cand, subj, body), (delivery_status, err_msg) in zip(prepared, outcomes):
        if delivery_status == "sent":
            sent_count += 1
            if cand:
                if request.interview_date is not None:
                    cand.interview_date = request.interview_date
                if request.meeting_link is not None:
                    cand.meeting_link = request.meeting_link
                if request.template_type == "HR Round":
                    cand.status = models.CandidateStatus.EMAIL_SENT_HR
                elif request.template_type == "Tech Round":
                    cand.status = models.CandidateStatus.EMAIL_SENT_TECH
        elif delivery_status == "logged_fallback":
            fallback_count += 1
        else:
            failed_count += 1
            _log_fallback_email(email, subj, body)

        results.append(schemas.BulkEmailRecipientResult(
            email=email,
            name=resolved_name,
            status=delivery_status,
            detail=err_msg,
        ))

    if sent_count > 0:
        db.commit()

    return schemas.BulkEmailResponse(
        total=len(results),
        sent_count=sent_count,
        fallback_count=fallback_count,
        failed_count=failed_count,
        results=results,
    )


@router.post("/{candidate_id}/send-email")
async def send_email_to_candidate(
    candidate_id: int,
    request: schemas.EmailSendRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_active_user),
):
    """
    Send an email to a candidate.
    """
    candidate = db.query(models.Candidate).filter(models.Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    try:
        await send_email_async(candidate.email, request.subject, request.body)
        email_status = "sent successfully"
    except Exception as e:
        logger.warning(f"SMTP sending failed: {str(e)}. Falling back to console printing.")
        _log_fallback_email(candidate.email, request.subject, request.body)
        email_status = "logged to server console (SMTP authentication/sending failed)"
        
    if request.interview_date is not None:
        candidate.interview_date = request.interview_date
    if request.meeting_link is not None:
        candidate.meeting_link = request.meeting_link
        
    if email_status == "sent successfully":
        if request.template_type == "HR Round":
            candidate.status = models.CandidateStatus.EMAIL_SENT_HR
        elif request.template_type == "Tech Round":
            candidate.status = models.CandidateStatus.EMAIL_SENT_TECH

    db.commit()
    db.refresh(candidate)
    return {"detail": f"Email {email_status}"}

