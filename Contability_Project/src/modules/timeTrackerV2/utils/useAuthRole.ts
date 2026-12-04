import { useEffect, useState } from "react";
import { onIdTokenChanged, User } from "firebase/auth";
import { auth } from "../../../firebase/config";

export function useAuthRole() {
    const [user, setUser] = useState<User | null>(null);
    const [role, setRole] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const unsubscribe = onIdTokenChanged(auth, async (u) => {
            setUser(u);
            if (u) {
                const result = await u.getIdTokenResult();
                setRole((result.claims.role as string) ?? null);
            } else {
                setRole(null);
            }
            setLoading(false);
        });
        return unsubscribe;
    }, []);

    return { user, role, loading };
}