/** Shapes returned by the API. Private fields never leave the server. */

export function publicProfessional(row, extra = {}) {
  if (!row) return null;
  return {
    id: row.id,
    professional_id: row.professional_id,
    full_name: row.full_name,
    business_name: row.business_name,
    profession: row.profession,
    service_category: row.service_category,
    services: row.services || [],
    skills: row.skills || [],
    description: row.description,
    experience: row.experience,
    state: row.state,
    district: row.district,
    city: row.city,
    locality: row.locality,
    service_areas: row.service_areas || [],
    profile_image: row.profile_image,
    gallery_images: row.gallery_images || [],
    is_verified: row.is_verified,
    is_published: row.is_published,
    approval_status: row.approval_status,
    payment_status: row.payment_status,
    views: row.views,
    created_at: row.created_at,
    ...extra,
  };
}

/** Owner/admin view — adds the private address, email and dashboard counters. */
export function ownProfessional(row, extra = {}) {
  if (!row) return null;
  return {
    ...publicProfessional(row, extra),
    user_id: row.user_id,
    mobile_number: row.mobile_number,
    email: row.email,
    full_address: row.full_address,
    category_id: row.category_id,
    rejection_reason: row.rejection_reason,
    is_active: row.is_active,
    inquiries_count: row.inquiries_count,
    contact_requests: row.contact_requests,
    search_appearances: row.search_appearances,
    plan_id: row.plan_id,
    plan_expires_at: row.plan_expires_at,
    updated_at: row.updated_at,
  };
}

export function adminProfessional(row) {
  return {
    ...ownProfessional(row),
    owner_email: row.owner_email,
    owner_status: row.owner_status,
    verification_document_url: row.verification_document_url || null,
  };
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    role: row.role,
    email: row.email,
    mobile: row.mobile,
    full_name: row.full_name,
    status: row.status,
    created_at: row.created_at,
  };
}

export function payment(row) {
  if (!row) return null;
  return {
    id: row.id,
    plan_id: row.plan_id,
    plan_name: row.plan_name,
    amount: row.amount,
    currency: row.currency,
    method: row.method,
    status: row.status,
    utr: row.utr,
    utr_submitted_at: row.utr_submitted_at,
    verified_at: row.verified_at,
    note: row.note,
    gateway: row.gateway,
    created_at: row.created_at,
  };
}

export function inquiry(row) {
  return {
    id: row.id,
    professional_id: row.professional_id,
    professional_name: row.professional_name || null,
    business_name: row.business_name || null,
    customer_name: row.customer_name || row.name,
    mobile: row.mobile,
    type: row.type,
    message: row.message,
    status: row.status,
    created_at: row.created_at,
  };
}

export function plan(row) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    price: row.price,
    duration_days: row.duration_days,
    benefits: row.benefits || [],
    is_active: row.is_active,
  };
}
