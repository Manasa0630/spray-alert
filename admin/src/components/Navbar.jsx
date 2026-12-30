import { useAuth } from '../context/AuthContext';

export default function Navbar({ onToggleSidebar }) {
  const { admin, logout } = useAuth();

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 lg:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-100 lg:hidden"
          aria-label="Toggle navigation"
        >
          Menu
        </button>
        <h1 className="text-base font-semibold text-slate-900">
          Spray Alert Admin
        </h1>
      </div>

      <div className="flex items-center gap-4">
        {admin && (
          <span className="hidden text-sm text-slate-600 sm:inline">
            {admin.name} ({admin.email})
          </span>
        )}
        <button
          type="button"
          onClick={logout}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Logout
        </button>
      </div>
    </header>
  );
}
