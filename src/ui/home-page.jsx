import React from 'react';
import {
  ArrowDownRight, Camera, ClipboardList, Database, HardHat, MapPin, Package, UserCheck,
} from 'lucide-react';

export function HomeOverview({ user, profile, onNavigate }) {
  const isAdmin = Boolean(user?.isAdmin || profile?.role === 'admin');
  const cards = [
    { key: 'attendance', title: 'Attendance', description: 'Mark check-in / check-out with selfie & GPS.', Icon: Camera, color: 'attendance' },
    { key: 'work', title: 'Work upload', description: 'Upload site work details and progress.', Icon: HardHat, color: 'work' },
    { key: 'records', title: 'Work view', description: 'View saved attendance, work logs, and surveys.', Icon: ClipboardList, color: 'advance' },
    { key: 'site_visit', title: 'Site survey', description: 'Log site survey visits with photo & GPS.', Icon: MapPin, color: 'site-visit' },
    ...(isAdmin ? [
      { key: 'data_access', title: 'Data access', description: 'Profiles, reset requests, logs & salary.', Icon: Database, color: 'admin' },
      { key: 'inventory', title: 'Inventory', description: 'Manage equipment & stock (Admin only).', Icon: Package, color: 'work' },
    ] : []),
  ];

  return <>
    <section className="form-card profile-summary-card" aria-label="Profile summary">
      <div className="profile-summary-head">
        <span className="feature-icon employee"><UserCheck size={22} /></span>
        <div>
          <h2>{profile?.full_name || user?.name}</h2>
          <p className="help">
            {profile?.mobile_no ? `Mobile: ${profile.mobile_no}` : 'Field account'}
            {profile?.join_date ? ` · Joined ${profile.join_date}` : ''}
            {isAdmin ? ' · Admin' : user?.managerId ? ' · Employee' : ' · Manager'}
          </p>
        </div>
      </div>
    </section>

    <section className="section">
      <div className="section-heading"><h2>Workspace</h2></div>
      <div className="actions home-actions-grid">
        {cards.map(({ key, title, description, Icon, color }) => (
          <button type="button" className="action-card" key={key} onClick={() => onNavigate(key)}>
            <span className={'feature-icon ' + color}><Icon size={23} /></span>
            <span className="action-text"><strong>{title}</strong><small>{description}</small></span>
            <ArrowDownRight className="action-arrow" size={19} />
          </button>
        ))}
      </div>
    </section>
  </>;
}
