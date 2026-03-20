import { useState } from 'react';
import { createHod } from '../../api/admin';
import type { CreateHodPayload } from '../../api/admin';

type AdminCreateHodTabProps = {
    availableDepartments: string[];
};

const EMPTY_FORM: CreateHodPayload = {
    email: '', temp_password: '', full_name: '', department_id: '',
};

export default function AdminCreateHodTab({ availableDepartments }: AdminCreateHodTabProps) {
    const [form, setForm] = useState(EMPTY_FORM);
    const [creating, setCreating] = useState(false);
    const [createStatus, setCreateStatus] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

    async function handleCreate(e: React.FormEvent) {
        e.preventDefault();
        setCreateStatus(null);
        const required: (keyof CreateHodPayload)[] = ['email', 'temp_password', 'full_name', 'department_id'];
        const missing = required.filter(k => !form[k].trim());
        if (missing.length) { setCreateStatus({ type: 'err', msg: `Missing: ${missing.join(', ')}` }); return; }

        setCreating(true);
        try {
            const res = await createHod({
                email: form.email.trim(),
                temp_password: form.temp_password.trim(),
                full_name: form.full_name.trim(),
                department_id: form.department_id.trim(),
            });
            setCreateStatus({ type: 'ok', msg: `✓ HOD ${res.full_name} (${res.email}) created successfully.` });
            setForm(EMPTY_FORM);
        } catch (e: any) {
            const msg = e?.response?.data?.message ?? e?.message;
            setCreateStatus({ type: 'err', msg: `Error: ${msg}` });
        } finally {
            setCreating(false);
        }
    }

    function fc(name: keyof CreateHodPayload, value: string) {
        setForm(f => ({ ...f, [name]: value }));
        setCreateStatus(null);
    }

    return (
        <div className="adm-panel">
            <h2 className="adm-section-h2">Create Head of Department</h2>
            <p className="section-desc" style={{ marginBottom: 20 }}>
                Creates a Cognito account and assigns the HOD role. The HOD can then create students in their department.
            </p>

            <form className="adm-form" onSubmit={handleCreate} noValidate autoComplete="off">
                <div className="card" style={{ maxWidth: 600, margin: '0 auto', padding: '32px' }}>
                    <h2 className="adm-section-h2" style={{ marginTop: 0 }}>➕ Create HOD Account</h2>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        <div className="input-group">
                            <label className="adm-label">Full Name</label>
                            <input className="input" placeholder="e.g. Dr. A. Smith"
                                value={form.full_name} onChange={e => fc('full_name', e.target.value)} required />
                        </div>
                        <div className="input-group">
                            <label className="adm-label">Email Address</label>
                            <input className="input" type="email" placeholder="hod.cse@college.edu"
                                autoComplete="off"
                                value={form.email} onChange={e => fc('email', e.target.value)} required />
                        </div>
                        <div className="input-group">
                            <label className="adm-label">Department ID</label>
                            <select className="input" value={form.department_id} onChange={e => fc('department_id', e.target.value)} required>
                                <option value="" disabled>Select Department</option>
                                {availableDepartments.map(d => (
                                    <option key={d} value={d}>{d}</option>
                                ))}
                            </select>
                        </div>
                        <div className="input-group">
                            <label className="adm-label">Temporary Password</label>
                            <input className="input" type="password" placeholder="Min 8 chars, 1 uppercase, 1 number"
                                autoComplete="new-password"
                                value={form.temp_password} onChange={e => fc('temp_password', e.target.value)} required />
                            <span style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                                The HOD will be forced to change this upon first login.
                            </span>
                        </div>

                        <button className="btn-primary" type="submit" disabled={creating} style={{ marginTop: 12 }}>
                            {creating ? 'Creating Account...' : 'Create HOD Account'}
                        </button>

                        {createStatus && (
                            <div className={`status-banner ${createStatus.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span>{createStatus.msg}</span>
                                <button type="button" onClick={() => setCreateStatus(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}>✕</button>
                            </div>
                        )}
                    </div>
                </div>
            </form>
        </div>
    );
}
