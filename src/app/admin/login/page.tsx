import { loginAdmin } from "@/actions/auth";
import { Brand } from "@/components/brand";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { PasswordInput } from "@/components/ui/password-input";

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main id="main-content" className="auth-shell">
      <div className="container">
        <div className="row justify-content-center">
          <div className="col-sm-10 col-md-7 col-lg-5 col-xl-4">
            <div className="auth-card">
              <div className="p-4 p-md-5">
                <Brand name="JayTech ISP" sublabel="Operations Console" href="/admin/login" />

                <div className="mt-4 pt-3 border-top">
                  <div className="d-inline-flex align-items-center gap-1 eyebrow mb-2">
                    <Icon name="shield-lock" size={13} />
                    <span>Private management network</span>
                  </div>
                  <h1 className="h4 fw-bold mb-1">Administrator sign in</h1>
                  <p className="text-secondary small mb-4">
                    Authorized ISP operations personnel only. All sessions and configuration actions are recorded in the audit log.
                  </p>

                  {error && (
                    <Alert variant="danger" dismissible>
                      {error}
                    </Alert>
                  )}

                  <form action={loginAdmin} className="d-grid gap-3">
                    <div>
                      <label className="form-label" htmlFor="admin-email">
                        Work email
                      </label>
                      <input
                        className="form-control"
                        type="email"
                        id="admin-email"
                        name="email"
                        required
                        autoComplete="username"
                        placeholder="admin@isp.example"
                      />
                    </div>
                    <div>
                      <label className="form-label" htmlFor="admin-password">
                        Password
                      </label>
                      <PasswordInput
                        id="admin-password"
                        name="password"
                        required
                        autoComplete="current-password"
                      />
                    </div>
                    <SubmitButton
                      className="btn-primary w-100 mt-1"
                      pendingLabel="Signing in…"
                    >
                      Sign in securely
                    </SubmitButton>
                  </form>
                </div>
              </div>
            </div>
            <p className="text-center small text-secondary mt-3 mb-0">
              Protected by per-account rate limiting and encrypted session cookies.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
