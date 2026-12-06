import Link from "next/link";
import { registerCustomer } from "@/actions/auth";
import { Brand } from "@/components/brand";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { getPublicTenant } from "@/lib/tenancy";

export const metadata = { title: "Create account" };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const [{ error, next }, tenant] = await Promise.all([
    searchParams,
    getPublicTenant().catch(() => null),
  ]);
  const brandName = tenant?.name ?? "JayTech Internet";

  return (
    <main id="main-content" className="auth-shell">
      <div className="container">
        <div className="row justify-content-center">
          <div className="col-lg-8 col-xl-7">
            <div className="card auth-card">
              <div className="card-body p-4 p-md-5">
                <Brand name={brandName} />
                <div className="eyebrow mt-4 mb-1">New Subscriber</div>
                <h1 className="h4 fw-bold mb-1">Create your customer account</h1>
                <p className="small text-secondary mb-4">
                  Register once to purchase packages, track usage, and retrieve your HotSpot credentials anytime.
                </p>

                {error && (
                  <Alert variant="danger" dismissible>
                    {error}
                  </Alert>
                )}

                <form action={registerCustomer} className="row g-3">
                  <input type="hidden" name="next" value={next ?? ""} />
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="firstName">
                      First name
                    </label>
                    <input
                      className="form-control"
                      id="firstName"
                      name="firstName"
                      required
                      minLength={2}
                      autoComplete="given-name"
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="lastName">
                      Last name
                    </label>
                    <input
                      className="form-control"
                      id="lastName"
                      name="lastName"
                      required
                      minLength={2}
                      autoComplete="family-name"
                    />
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="address">
                      Residential address
                    </label>
                    <textarea
                      className="form-control"
                      id="address"
                      name="residentialAddress"
                      required
                      minLength={10}
                      rows={2}
                      autoComplete="street-address"
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="email">
                      Email address
                    </label>
                    <input
                      className="form-control"
                      type="email"
                      id="email"
                      name="email"
                      required
                      autoComplete="email"
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label" htmlFor="phone">
                      Nigerian phone number
                    </label>
                    <input
                      className="form-control"
                      type="tel"
                      id="phone"
                      name="phone"
                      placeholder="0801 234 5678"
                      required
                      autoComplete="tel"
                    />
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="password">
                      Portal password
                    </label>
                    <PasswordInput
                      id="password"
                      name="password"
                      required
                      minLength={10}
                      autoComplete="new-password"
                    />
                    <div className="form-text">
                      Use at least 10 characters. This secures your customer account and is separate from your Wi-Fi voucher password.
                    </div>
                  </div>
                  <div className="col-12">
                    <div className="form-check">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="privacyConsent"
                        name="privacyConsent"
                        required
                      />
                      <label className="form-check-label small" htmlFor="privacyConsent">
                        I agree that {brandName} may use my details to provide internet service, process payments, prevent abuse, and meet legal obligations.
                      </label>
                    </div>
                    <p className="privacy-note mt-2 mb-0">
                      Customer and transaction records are retained only as required for service delivery, security, accounting, and applicable Nigerian law.
                    </p>
                  </div>
                  <div className="col-12">
                    <div className="form-check">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="marketingConsent"
                        name="marketingConsent"
                      />
                      <label className="form-check-label small" htmlFor="marketingConsent">
                        Send me optional service updates and package offers.
                      </label>
                    </div>
                  </div>
                  <div className="col-12 mt-3">
                    <SubmitButton
                      variant="primary"
                      size="lg"
                      className="w-100"
                      loadingLabel="Creating account…"
                    >
                      Create account
                    </SubmitButton>
                  </div>
                </form>

                <p className="small text-secondary text-center mt-4 mb-0">
                  Already registered?{" "}
                  <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
                    Sign in
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
