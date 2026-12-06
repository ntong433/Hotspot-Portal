import Link from "next/link";
import { loginCustomer } from "@/actions/auth";
import { Brand } from "@/components/brand";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { getPublicTenant } from "@/lib/tenancy";

export const metadata = { title: "Sign in" };

export default async function CustomerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string; next?: string }>;
}) {
  const [{ error, notice, next }, tenant] = await Promise.all([
    searchParams,
    getPublicTenant().catch(() => null),
  ]);
  const brandName = tenant?.name ?? "JayTech Internet";

  return (
    <main id="main-content" className="auth-shell">
      <div className="container">
        <div className="row justify-content-center">
          <div className="col-md-7 col-lg-5">
            <div className="card auth-card">
              <div className="card-body p-4 p-md-5">
                <Brand name={brandName} />
                <div className="eyebrow mt-4 mb-1">Subscriber Portal</div>
                <h1 className="h4 fw-bold mb-1">Sign in to your account</h1>
                <p className="small text-secondary mb-4">
                  Buy a new package, retrieve voucher credentials, or renew an existing subscription.
                </p>

                {error && (
                  <Alert variant="danger" dismissible>
                    {error}
                  </Alert>
                )}
                {notice && (
                  <Alert variant="info" dismissible>
                    {notice}
                  </Alert>
                )}

                <form action={loginCustomer} className="d-grid gap-3">
                  <input type="hidden" name="next" value={next ?? ""} />
                  <div>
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
                  <div>
                    <label className="form-label" htmlFor="password">
                      Password
                    </label>
                    <PasswordInput
                      id="password"
                      name="password"
                      required
                      autoComplete="current-password"
                    />
                  </div>
                  <SubmitButton
                    variant="primary"
                    size="lg"
                    className="w-100 mt-1"
                    loadingLabel="Signing in…"
                  >
                    Sign in
                  </SubmitButton>
                </form>

                <p className="small text-secondary text-center mt-4 mb-0">
                  New to {brandName}?{" "}
                  <Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
                    Create an account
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
