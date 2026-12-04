import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APP_METADATA, BRAND_COLORS, BRAND_IDENTITY } from '../../shared/brand';
import { DEFAULT_SYSTEM_SETTINGS } from '../database/seed';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

test('official LID Heart Center color palette tokens are valid 6-digit hex values', () => {
  const hexPattern = /^#[0-9A-F]{6}$/;
  for (const [key, value] of Object.entries(BRAND_COLORS)) {
    assert.match(value, hexPattern, `Invalid hex token for ${key}: ${value}`);
  }

  assert.equal(BRAND_COLORS.clinicalGreen, '#16834B');
  assert.equal(BRAND_COLORS.deepForestGreen, '#123C32');
  assert.equal(BRAND_COLORS.brandRed, '#D92332');
  assert.equal(BRAND_COLORS.softClinicalWhite, '#F7F9F8');
  assert.equal(BRAND_COLORS.pureWhite, '#FFFFFF');
  assert.equal(BRAND_COLORS.charcoalGreen, '#17251F');
  assert.equal(BRAND_COLORS.mutedGrey, '#78847D');
  assert.equal(BRAND_COLORS.softGrey, '#E8EDE9');
  assert.equal(BRAND_COLORS.paleGreen, '#EAF4EE');
});

test('official LID Heart Center identity fields and unverified hours rule are enforced', () => {
  assert.equal(BRAND_IDENTITY.businessName, 'LID HEART CENTER');
  assert.equal(BRAND_IDENTITY.displayName, 'LID Heart Center');
  assert.equal(BRAND_IDENTITY.businessType, 'Non-Surgical Cardiac Care Center');
  assert.equal(BRAND_IDENTITY.specializedService, 'Enhanced External Counter Pulsation (EECP) Therapy');
  assert.equal(
    BRAND_IDENTITY.address,
    '259 Nawab Sirajuddaula Road, Near Chittagong College East Hostel Gate, Chattogram, Bangladesh.'
  );
  assert.equal(BRAND_IDENTITY.phone, '+880 1615-500500');
  assert.equal(BRAND_IDENTITY.website, 'https://lidheartcenter.com/');
  assert.equal(BRAND_IDENTITY.operatingHours, null);
  assert.ok(APP_METADATA.title.includes('LID Heart Center'));
});

test('official logo and favicon assets exist in public directory', () => {
  const fullLogoPath = path.join(ROOT_DIR, 'public', BRAND_IDENTITY.logoFullPath.replace(/^\//, ''));
  const originalLogoPath = path.join(ROOT_DIR, 'public', BRAND_IDENTITY.logoOriginalPath.replace(/^\//, ''));
  const faviconPath = path.join(ROOT_DIR, 'public', BRAND_IDENTITY.faviconPath.replace(/^\//, ''));

  for (const filePath of [fullLogoPath, originalLogoPath, faviconPath]) {
    assert.equal(fs.existsSync(filePath), true, `Missing brand asset: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1000, `Unexpectedly small brand asset: ${filePath}`);
  }
});

test('default system settings use LID Heart Center identity without displaying operating hours', () => {
  assert.equal(DEFAULT_SYSTEM_SETTINGS.center_name, 'LID HEART CENTER');
  assert.equal(DEFAULT_SYSTEM_SETTINGS.center_phone, '+880 1615-500500');
  assert.equal(DEFAULT_SYSTEM_SETTINGS.center_website, 'https://lidheartcenter.com/');
  assert.equal(DEFAULT_SYSTEM_SETTINGS.currency_code, 'BDT');
  assert.equal(DEFAULT_SYSTEM_SETTINGS.currency_symbol, '৳');
  assert.equal(DEFAULT_SYSTEM_SETTINGS.working_hours, '');
});
