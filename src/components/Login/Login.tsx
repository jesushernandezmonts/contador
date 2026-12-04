import { useState } from "react";
import { Briefcase, ShieldCheck } from "lucide-react";
import { login } from "../../services/authService";
import "./Login.css";

const DEMO_PASSWORD = "DemoPassword123!";

const ACCESOS_DEMO = [
    { etiqueta: "Operador", detalle: "Conciliación diaria", email: "operator.demo@mock.local", icono: Briefcase },
    { etiqueta: "Administrador", detalle: "Procesos y configuración", email: "admin.demo@mock.local", icono: ShieldCheck },
];

export default function Login() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function entrar(correo: string, clave: string) {
        setLoading(true);
        setError(null);
        try {
            await login(correo, clave);
        } catch {
            setError("No se pudo iniciar sesión. Revise su correo y contraseña.");
        } finally {
            setLoading(false);
        }
    }

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        void entrar(email, password);
    }

    return (
        <main className="login-page">
            <section className="login-card" aria-labelledby="login-titulo">
                <header className="login-header">
                    <p className="login-marca">Despacho Contable</p>
                    <h1 id="login-titulo">Acceso al sistema de conciliación</h1>
                    <p className="login-sub">Ingrese con su cuenta del despacho para continuar.</p>
                </header>

                <form onSubmit={handleSubmit} className="login-form">
                    <label htmlFor="email">Correo del despacho</label>
                    <input
                        id="email"
                        type="email"
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                    />

                    <label htmlFor="password">Contraseña</label>
                    <input
                        id="password"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                    />

                    <button type="submit" className="login-btn" disabled={loading}>
                        {loading ? "Verificando…" : "Ingresar"}
                    </button>

                    {error && (
                        <p role="alert" className="login-error">
                            {error}
                        </p>
                    )}
                </form>

                {import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true" && (
                    <div className="login-demo">
                        <p className="login-demo-titulo">Acceso rápido de demostración</p>
                        <div className="login-demo-lista">
                            {ACCESOS_DEMO.map(({ etiqueta, detalle, email: correo, icono: Icono }) => (
                                <button
                                    key={correo}
                                    type="button"
                                    className="login-demo-btn"
                                    disabled={loading}
                                    onClick={() => void entrar(correo, DEMO_PASSWORD)}
                                >
                                    <Icono size={18} aria-hidden="true" />
                                    <span>
                                        <strong>{etiqueta}</strong>
                                        <small>{detalle}</small>
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </section>
        </main>
    );
}