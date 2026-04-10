import React from 'react';
import { Link, useNavigate } from 'react-router-dom';

const Layout = ({ children, user, showNav = true }) => {
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
      navigate('/login');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  return (
    <>
      <header className="topbar">
        <div className="container topbar__inner">
          <Link className="brand" to="/rooms">
            <img className="brand__logo" src="/img/collaboration_logo.png" alt="" />
            <span className="brand__text">CollabRoom</span>
          </Link>
          {showNav && (
            <nav className="nav">
              {user ? (
                <>
                  <span className="nav__user">{user.display_name}</span>
                  <button className="btn btn--ghost" onClick={handleLogout} type="button">
                    Se déconnecter
                  </button>
                </>
              ) : (
                <Link className="btn btn--ghost" to="/login">Connexion</Link>
              )}
            </nav>
          )}
        </div>
      </header>

      <main className="container">
        {children}
      </main>

      <footer className="footer">
        <div className="container footer__inner">
          <span>Projet Cloud Computing — Scalabilité & Haute disponibilité</span>
        </div>
      </footer>
    </>
  );
};

export default Layout;
