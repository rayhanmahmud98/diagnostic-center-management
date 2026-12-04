export const BRAND_COLORS = {
  clinicalGreen: '#16834B',
  clinicalGreenHover: '#126C3E',
  deepForestGreen: '#123C32',
  deepForestGreenBorder: '#1C4E42',
  brandRed: '#D92332',
  brandRedSoft: '#FDF2F3',
  softClinicalWhite: '#F7F9F8',
  pureWhite: '#FFFFFF',
  charcoalGreen: '#17251F',
  mutedGrey: '#78847D',
  softGrey: '#E8EDE9',
  paleGreen: '#EAF4EE',
} as const;

export const BRAND_IDENTITY = {
  businessName: 'LID HEART CENTER',
  displayName: 'LID Heart Center',
  businessType: 'Non-Surgical Cardiac Care Center',
  specializedService: 'Enhanced External Counter Pulsation (EECP) Therapy',
  address: '259 Nawab Sirajuddaula Road, Near Chittagong College East Hostel Gate, Chattogram, Bangladesh.',
  phone: '+880 1615-500500',
  website: 'https://lidheartcenter.com/',
  websiteLabel: 'lidheartcenter.com',
  email: 'info@lidheartcenter.com',
  logoFullPath: '/brand/lid-logo.png',
  logoOriginalPath: '/assets/aistudio/WhatsApp_Image_2026-11-02_at_13.22.53_897db060.jpeg',
  faviconPath: '/brand/lid-favicon.png',
  reportFooterNote: 'Results must be correlated clinically by the attending cardiologist or physician.',
  invoiceFooterNote: 'Thank you for choosing LID Heart Center — Non-Surgical Cardiac Care & EECP Therapy.',
  // Intentionally null until confirmed by organization (do not display unverified hours)
  operatingHours: null as string | null,
} as const;

export const APP_METADATA = {
  title: 'LID Heart Center — Non-Surgical Cardiac Care Center',
  description:
    'LID Heart Center clinical operations and patient management system for Non-Surgical Cardiac Care and Enhanced External Counter Pulsation (EECP) Therapy in Chattogram, Bangladesh.',
} as const;
