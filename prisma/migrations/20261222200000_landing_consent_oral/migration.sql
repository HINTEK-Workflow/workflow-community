-- Muntligt medgivande (2026-12-22): a company's consent to be shown among the customer companies may also be given orally and
-- recorded by HINTEK's administrator. Additive: only the check widens with 'oral'; every stored consent is kept as it is, and the
-- old app never writes an 'oral'.
BEGIN;
ALTER TABLE "LandingCustomerConsent" DROP CONSTRAINT IF EXISTS "LandingCustomerConsent_how_check";
ALTER TABLE "LandingCustomerConsent" ADD CONSTRAINT "LandingCustomerConsent_how_check" CHECK ("how" IN ('email', 'agreement', 'form', 'oral', 'other'));
COMMIT;
