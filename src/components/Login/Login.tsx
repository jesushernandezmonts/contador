import { useState } from "react";
import { login } from "../../services/authService";

export default function Login() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            await login(email, password);
        } catch {
            setError("No se pudo iniciar sesión. Revisa tu correo y contraseña.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div
            style={{
                minHeight: "100vh",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "1.5rem",
            }}
        >
            <form
                onSubmit={handleSubmit}
                className="card"
                style={{
                    width: "100%",
                    maxWidth: "400px",
                    padding: "2rem",
                    display: "flex",
                    flexDirection: "column",
                    gap: "1rem",
                }}
            >
                <div style={{ marginBottom: "0.25rem" }}>
                    <h1 style={{ fontSize: "1.35rem", margin: 0 }}>Contador · Time Tracker</h1>
                    <p style={{ margin: "0.25rem 0 0", opacity: 0.75, fontSize: "0.9rem" }}>
                        Inicia sesión para conciliar tu jornada
                    </p>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                    <label htmlFor="email" style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                        Correo
                    </label>
                    <input
                        id="email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="operator.demo@mock.local"
                        required
                        style={{ padding: "0.55rem 0.75rem", borderRadius: "6px", border: "1px solid #cbd5e1" }}
                    />
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                    <label htmlFor="password" style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                        Contraseña
                    </label>
                    <input
                        id="password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        required
                        style={{ padding: "0.55rem 0.75rem", borderRadius: "6px", border: "1px solid #cbd5e1" }}
                    />
                </div>

                <button type="submit" disabled={loading} className="btn btn-primary" style={{ marginTop: "0.5rem" }}>
                    {loading ? "Entrando…" : "Entrar"}
                </button>

                {error && (
                    <p role="alert" style={{ color: "#dc2626", margin: 0, fontSize: "0.9rem" }}>
                        {error}
                    </p>
                )}
            </form>
        </div>
    );
}