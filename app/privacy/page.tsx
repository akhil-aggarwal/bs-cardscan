import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy – MelaMemo" };

const EMAIL = "melamemo.support@gmail.com";
const Mail = () => <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;

const PROVIDERS = [
  ["Google Firebase", "Sign-in and the database", "Your account, cards, thumbnails, kept photos, settings, usage, errors, feedback. Stored in Google's data centres in Mumbai, India (asia-south1)"],
  ["Google Gemini API", "Reads the text on card photos and turns voice notes into text", "Card photos and voice audio, sent when you scan or record"],
  ["Vercel", "Hosts the website and app", "Requests passing through, in data centres that may be outside India"],
  ["Vercel Blob", "Stores catalogue files you upload", "Your uploaded files"],
  ["WhatsApp", "Sends the follow-up messages you choose to send", "Only what you send. MelaMemo opens WhatsApp with your message; it cannot read your WhatsApp"],
];

/** Public page: readable without signing in (AppProvider lets /privacy through). */
export default function PrivacyPage() {
  return (
    <main className="wrap narrow legal">
      <p><a href="/">← Back to the app</a></p>
      <h1>Privacy Policy</h1>
      <p className="muted">Effective date: 18 December 2026 · Last updated: 18 December 2026</p>
      <p>MelaMemo is a free test version of an app that reads visiting cards, saves them as leads and helps you follow up on WhatsApp. This policy explains what data it collects, where it goes and who can see it, in line with India&apos;s Digital Personal Data Protection Act, 2023.</p>

      <h2>1. Who runs MelaMemo</h2>
      <p>MelaMemo is run by Mela Memo, 294 Green Land, Majitha-Batala Bypass Road, Amritsar-143001, Punjab, India (&quot;we&quot;). Contact: <Mail />. Grievance Officer: Akhil Aggarwal (see section 12).</p>

      <h2>2. Data about you</h2>
      <ul>
        <li><b>Account:</b> your name, email address and Google sign-in ID, from Google Sign-In.</li>
        <li><b>Details you add:</b> your company name, WhatsApp message templates, exhibitions you create, and catalogue files you upload to send to contacts.</li>
        <li><b>Usage:</b> how many cards you save and how many cards are read each day, used to run the test limits.</li>
        <li><b>App errors:</b> short error reports (what failed and when, app version, device type). These never contain card details.</li>
          <li><b>Device details:</b> your phone make and model, operating system and browser versions, screen size, memory and network type, used only to find and fix compatibility problems. No location, contacts, phone number or device ID is collected.</li>
        <li><b>Feedback:</b> anything you send from the Feedback page, including an optional screenshot and your last few app errors.</li>
      </ul>

      <h2>3. Data from the cards you scan</h2>
      <p>When you scan a card, MelaMemo stores the details on it (such as name, company, phone, email, address, website and GST number), a small thumbnail, your notes and voice notes as text, and labels such as exhibition, buyer or vendor, and follow-up stage.</p>
      <ul>
        <li><b>Full card photos</b> are kept only if you leave Settings, Card photos switched on. Otherwise only the thumbnail is kept. You can delete all photos at any time in Settings.</li>
        <li><b>Voice notes:</b> audio is sent for transcription and only the resulting text is saved. The audio is not stored.</li>
        <li><b>You are responsible for these contacts.</b> You decide whose cards to scan and how to contact them. We only store and process card data to provide the app to you, and we never contact the people on your cards, sell their details or share them with anyone.</li>
      </ul>

      <h2>4. Who can see your data</h2>
      <ul>
        <li><b>Your cards, photos and settings are private to your account.</b> The database&apos;s security rules block everyone else from reading them through the app, including the app&apos;s admin.</li>
        <li><b>The admin sees only:</b> your name and email, when you joined and were last active, how many cards and photos you have, how often the AI read cards correctly (as totals, with no card details), your daily usage, app errors, and feedback you choose to send.</li>
        <li>As the operator of the database, we could technically access stored data through Google&apos;s admin console. We do not, except when you ask us to for support or when the law requires it.</li>
      </ul>

      <h2>5. Where your data goes</h2>
      <div className="tablebox">
        <table>
          <thead><tr><th>Provider</th><th>What it does</th><th>Data it handles</th></tr></thead>
          <tbody>{PROVIDERS.map(([p, w, d]) => <tr key={p}><td><b>{p}</b></td><td>{w}</td><td>{d}</td></tr>)}</tbody>
        </table>
      </div>
      <p><b>Important:</b> during this free test, MelaMemo uses Google&apos;s free Gemini service. Under its terms, Google may use the photos and audio sent to it to improve its products. Do not scan cards you are not comfortable sharing with Google.</p>
      <p>Some of these providers process data outside India, which the DPDP Act allows except for countries the Government restricts.</p>

      <h2>6. Data kept on your phone</h2>
      <p>To work in crowded halls with poor internet, the app keeps cards waiting to be read, and a copy of your saved data, on your phone until they are uploaded. Signing out or clearing the browser&apos;s site data removes them from the phone.</p>

      <h2>7. How long data is kept</h2>
      <ul>
        <li>Cards, photos and notes stay until you delete them, close your account, or the test ends.</li>
        <li>When you leave the test or ask us to, we delete your account and data within 30 days.</li>
        <li>Daily usage counts and error reports are kept for up to 180 days.</li>
      </ul>

      <h2>8. Your rights</h2>
      <p>You can see, correct, export (Dashboard, CSV) and delete your cards and photos in the app at any time. You can also ask us to delete your whole account, withdraw your consent (which ends your use of the test), or name someone to act for you. Write to <Mail />; we reply within 7 days and complete requests within 30 days. If you are not satisfied, you can complain to the Data Protection Board of India.</p>

      <h2>9. Security</h2>
      <p>Data is encrypted in transit and stored with Google&apos;s encryption at rest. Database rules keep each person&apos;s cards in their own space. If a data breach happens, we will inform the affected people and the Data Protection Board of India as the law requires.</p>

      <h2>10. Children</h2>
      <p>MelaMemo is a business tool for people aged 18 and over.</p>

      <h2>11. Changes</h2>
      <p>We will tell you in the app before any important change to this policy takes effect.</p>

      <h2>12. Grievance Officer and contact</h2>
      <p>Akhil Aggarwal, Mela Memo, 294 Green Land, Majitha-Batala Bypass Road, Amritsar-143001, Punjab, India. Email: <Mail /> (Monday to Saturday, 10 am to 6 pm IST). We acknowledge complaints within 24 hours and resolve them within 15 days, and data requests within 30 days.</p>
    </main>
  );
}
