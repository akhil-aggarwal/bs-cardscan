"use client";
import type { MyDetails } from "@/lib/leads";

/** The 5 questions that write your buyer and vendor WhatsApp messages. */
export default function MyDetailsFields({ me, onChange }: { me: MyDetails; onChange: (m: MyDetails) => void }) {
  const set = (k: keyof MyDetails) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...me, [k]: e.target.value });
  return (
    <div className="mydetails">
      <label className="f">Your name *<input value={me.name} onChange={set("name")} autoComplete="name" required maxLength={80} placeholder="e.g. Rahul Sharma" /></label>
      <label className="f">Your company<input value={me.company} onChange={set("company")} autoComplete="organization" maxLength={80} placeholder="e.g. Sharma Foods" /></label>
      <label className="f">Your designation<input value={me.designation} onChange={set("designation")} autoComplete="organization-title" maxLength={60} placeholder="e.g. Director, Sales Manager" /></label>
      <label className="f">Your mobile / WhatsApp number<input type="tel" inputMode="tel" value={me.phone} onChange={set("phone")} autoComplete="tel" maxLength={20} placeholder="e.g. +91 98765 43210" /></label>
      <label className="f">What you sell or do (one line)<input value={me.offer} onChange={set("offer")} maxLength={120} placeholder="e.g. roasted snacks and namkeen for retail and private label" /></label>
    </div>
  );
}
