import { useState, useEffect } from 'react'
import './App.css'
import Auth from './Auth'

const API_BASE_URL = 'http://localhost:8000'

const defaultPerson = {
  name: 'Professional',
  role: 'Professional',
  company: 'Company',
  match: 0,
  initials: 'P',
  color: 'purple',
  matched_skills: [],
  reason: '',
}

function createActivity(type, title, description) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    title,
    description,
    timestamp: new Date().toISOString(),
  }
}

function App() {
  const [activePage, setActivePage] = useState('Dashboard')

  // Authentication states
  const [user, setUser] = useState(null)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true)

  // Profile states
  const [profile, setProfile] = useState('')
  const [careerGoal, setCareerGoal] = useState('')
  const [preferredRoles, setPreferredRoles] = useState('')
  const [profileId, setProfileId] = useState(null)
  const [isLoadingProfile, setIsLoadingProfile] = useState(true)
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [profileStatus, setProfileStatus] = useState('')
  const [profileStatusType, setProfileStatusType] = useState('')

  // Recommendation states
  const [connections, setConnections] = useState([])
  const [isLoadingConnections, setIsLoadingConnections] = useState(true)
  const [recommendationError, setRecommendationError] = useState('')

  // Search and message states
  const [search, setSearch] = useState('')
  const [selectedPerson, setSelectedPerson] = useState(defaultPerson)
  const [message, setMessage] = useState('')

  // Message customization states
  const [messageTone, setMessageTone] = useState('Professional')
  const [messageType, setMessageType] = useState('Recruiter Outreach')
  const [connectionReason, setConnectionReason] = useState('')

  // Activity history, kept separate for each signed-in user
  const [activityState, setActivityState] = useState({
    userId: null,
    activities: [],
    loaded: false,
  })

  const activities =
    user && activityState.userId === user.id
      ? activityState.activities
      : []

 

  const messagesGenerated = activities.filter(
    (activity) => activity.type === 'message_generated'
  ).length

  const profileCompleteness = [
    profile.trim(),
    careerGoal.trim(),
    preferredRoles.trim(),
  ].filter(Boolean).length

  const completenessPercentage = Math.round(
    (profileCompleteness / 3) * 100
  )

  // Save loaded activity history for the matching signed-in user only
  useEffect(() => {
    if (!activityState.userId || !activityState.loaded) return

    try {
      localStorage.setItem(
        `netwiseActivities_${activityState.userId}`,
        JSON.stringify(activityState.activities)
      )
    } catch (error) {
      console.error('Could not save activity history:', error)
    }
  }, [activityState])

  // Load activity history when a user successfully authenticates.
  // This runs after the authentication response, not during rendering.
  const handleAuthenticated = (authenticatedUser) => {
    let savedActivities = []

    try {
      const storageKey = `netwiseActivities_${authenticatedUser.id}`
      const savedData = localStorage.getItem(storageKey)
      const parsedActivities = savedData ? JSON.parse(savedData) : []

      savedActivities = Array.isArray(parsedActivities)
        ? parsedActivities
        : []
    } catch (error) {
      console.error('Could not load activity history:', error)
    }

    setActivityState({
      userId: authenticatedUser.id,
      activities: savedActivities,
      loaded: true,
    })
    setUser(authenticatedUser)
  }

  // Record networking activity
  const recordActivity = (type, title, description) => {
    if (!user) return

    const newActivity = createActivity(type, title, description)

    setActivityState((previousState) => ({
      userId: user.id,
      loaded: true,
      activities: [
        newActivity,
        ...(previousState.userId === user.id
          ? previousState.activities
          : []),
      ],
    }))
  }

  // Format activity timestamp
  const formatActivityTime = (timestamp) => {
    const date = new Date(timestamp)

    return Number.isNaN(date.getTime())
      ? 'Recently'
      : date.toLocaleString()
  }

  // Fetch recommendations from backend
  const loadRecommendations = async () => {
    try {
      setIsLoadingConnections(true)
      setRecommendationError('')

      const response = await fetch(
        `${API_BASE_URL}/api/recommendations/`,
        {
          credentials: 'include',
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.detail || 'Unable to load recommendations.'
        )
      }

      const fetchedConnections = result.recommendations || []

      setConnections(fetchedConnections)

      if (fetchedConnections.length > 0) {
        setSelectedPerson(fetchedConnections[0])
      } else {
        setSelectedPerson(defaultPerson)
      }
    } catch (error) {
      console.error('Recommendation loading error:', error)

      setRecommendationError(
        error.message || 'Could not connect to the recommendations API.'
      )

      setConnections([])
    } finally {
      setIsLoadingConnections(false)
    }
  }

  // Check whether the user is already authenticated
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
          credentials: 'include',
        })

        if (!response.ok) {
          setUser(null)
          return
        }

        const currentUser = await response.json()
        handleAuthenticated(currentUser)
      } catch (error) {
        console.error('Authentication check error:', error)
        setUser(null)
      } finally {
        setIsCheckingAuth(false)
      }
    }

    checkAuth()
  }, [])

  // Load the latest saved profile first, then load recommendations
  useEffect(() => {
    if (!user) return

    const loadProfile = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/profiles/`, {
          credentials: 'include',
        })

        if (!response.ok) {
          throw new Error('Unable to load profile information.')
        }

        const profiles = await response.json()

        if (profiles.length > 0) {
          // Select the latest profile instead of the oldest one
          const savedProfile = [...profiles].sort(
            (a, b) => b.id - a.id
          )[0]

          setProfileId(savedProfile.id)
          setProfile(savedProfile.linkedin_profile || '')
          setCareerGoal(savedProfile.career_goals || '')
          setPreferredRoles(savedProfile.preferred_roles || '')
        }

        // Wait until profile loading is complete before requesting matches
        await loadRecommendations()
      } catch (error) {
        console.error('Profile loading error:', error)

        setProfileStatus(
          'Could not load profile. Please check the backend connection.'
        )
        setProfileStatusType('error')

        setRecommendationError(
          'Unable to load your profile. Please check the backend.'
        )

        setConnections([])
        setIsLoadingConnections(false)
      } finally {
        setIsLoadingProfile(false)
      }
    }

    loadProfile()
  }, [user])

  // Save a new profile or update an existing profile
  const handleSaveProfile = async () => {
    if (!profile.trim()) {
      setProfileStatus(
        'Please enter your LinkedIn profile information.'
      )

      setProfileStatusType('error')
      return
    }

    setIsSavingProfile(true)
    setProfileStatus('')

    const profileData = {
      linkedin_profile: profile,
      career_goals: careerGoal,
      preferred_roles: preferredRoles,
    }

    try {
      const isUpdating = profileId !== null

      const response = await fetch(
        isUpdating
          ? `${API_BASE_URL}/api/profiles/${profileId}`
          : `${API_BASE_URL}/api/profiles/`,
        {
          method: isUpdating ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
          body: JSON.stringify(profileData),
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.detail || 'Something went wrong while saving your profile.'
        )
      }

      setProfileId(result.id)
      setPreferredRoles(result.preferred_roles || preferredRoles)

      setProfileStatus(
        isUpdating
          ? 'Profile updated successfully!'
          : 'Profile saved successfully!'
      )

      setProfileStatusType('success')

      // Refresh recommendations after saving
      await loadRecommendations()
    } catch (error) {
      console.error('Profile saving error:', error)

      setProfileStatus(
        error.message || 'Unable to save your profile.'
      )

      setProfileStatusType('error')
    } finally {
      setIsSavingProfile(false)
    }
  }

  // Log out the current user
  const handleLogout = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      })

      if (!response.ok) {
        throw new Error('Unable to log out. Please try again.')
      }

      setUser(null)
      setActivePage('Dashboard')
      setProfile('')
      setCareerGoal('')
      setPreferredRoles('')
      setProfileId(null)
      setConnections([])
      setActivityState({ userId: null, activities: [], loaded: false })
      setMessage('')
      setRecommendationError('')
      setProfileStatus('')
      setIsLoadingProfile(true)
    } catch (error) {
      console.error('Logout error:', error)
      alert(error.message || 'Unable to log out. Please try again.')
    }
  }

  // Navigation items
  const navigation = [
    { name: 'Dashboard', icon: '⌂' },
    { name: 'My Profile', icon: '♙' },
    { name: 'Find Connections', icon: '◎' },
    { name: 'Message Generator', icon: '✉' },
    { name: 'Activity', icon: '↗' },
  ]

  // Filter recommendations
  const filteredConnections = connections.filter((person) =>
    `${person.name} ${person.role} ${person.company}`
      .toLowerCase()
      .includes(search.toLowerCase())
  )

  const handleNavigation = (page) => {
    setActivePage(page)
  }

  // Generate a personalized networking message
  const generatePersonalizedMessage = (
    person = selectedPerson,
    customReason = connectionReason
  ) => {
    const firstName = person.name.split(' ')[0]

    const toneOpening = {
      Professional: `Hello ${firstName}, I came across your professional profile and was interested in your work at ${person.company}.`,
      Friendly: `Hi ${firstName}! I came across your profile and would love to connect with you.`,
      Confident: `Hello ${firstName}, your experience at ${person.company} caught my attention, and I would value the opportunity to connect.`,
    }

    const reasonText = customReason.trim()

    const reason = reasonText
      ? `${reasonText.replace(/[.!?]+$/, '')}.`
      : `I am interested in learning from professionals working in ${person.role.toLowerCase()}.`

    const purpose =
      messageType === 'Recruiter Outreach'
        ? 'I am exploring fresher opportunities in AI, Data Science and related fields.'
        : 'I am interested in learning about your professional journey and exchanging insights.'

    const closing = {
      Professional:
        'I would appreciate the opportunity to connect. Thank you for your time.',
      Friendly:
        'It would be great to connect and learn from your experience. Thanks!',
      Confident:
        'I look forward to connecting and learning from your insights. Thank you.',
    }

    const generatedMessage = `${toneOpening[messageTone]} ${reason} I am currently pursuing B.Tech in Computer Science (AI & Data Science), with interests in Python, SQL and Machine Learning. ${purpose} ${closing[messageTone]}`

    setMessage(generatedMessage)

    recordActivity(
      'message_generated',
      'Personalized message generated',
      `A ${messageTone.toLowerCase()} ${messageType.toLowerCase()} message was prepared for ${person.name} at ${person.company}.`
    )
  }

  // Select a professional and open the message generator
  const handleSelectPerson = (person) => {
    setSelectedPerson(person)
    setConnectionReason('')
    setActivePage('Message Generator')
    generatePersonalizedMessage(person, '')
  }

  // Reusable recommendation card
  const renderConnection = (person) => (
    <div className="connection-row" key={person.name}>
      <div className={`person-avatar ${person.color || 'purple'}`}>
        {person.initials || person.name?.charAt(0) || 'P'}
      </div>

      <div className="person-details">
        <strong>{person.name}</strong>
        <span>{person.role} | {person.company}</span>

        {person.matched_skills?.length > 0 && (
          <small>
            Matched skills: {person.matched_skills.join(', ')}
          </small>
        )}

        {person.reason && <small>{person.reason}</small>}
      </div>

      <div className="match-score">
        <strong>{person.match}%</strong>
        <span>Match</span>
      </div>

      <button
        className="connect-button"
        onClick={() => handleSelectPerson(person)}
      >
        Generate message
      </button>
    </div>
  )

  // Show a loading screen while checking the login session
  if (isCheckingAuth) {
    return (
      <div
        className="auth-loading"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          fontFamily: 'inherit',
          color: '#252b45',
        }}
      >
        Checking your session...
      </div>
    )
  }

  // Show login/register page when the user is not logged in
  if (!user) {
    return <Auth onAuthenticated={handleAuthenticated} />
  }

  // Create initials from the signed-in user's name
  const userInitials = (user.full_name || user.email || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">N</div>
          <div>
            <h2>Netwise<span>.</span></h2>
            <p>NETWORKING COPILOT</p>
          </div>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <nav className="navigation">
          {navigation.map((item) => (
            <button
              key={item.name}
              className={`nav-item ${activePage === item.name ? 'active' : ''}`}
              onClick={() => handleNavigation(item.name)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.name}

              {item.name === 'Find Connections' && (
                <span className="nav-count">{connections.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon">*</div>
            <h3>AI-powered networking</h3>
            <p>
              Build meaningful professional connections with smarter insights.
            </p>
          </div>

          <div className="user-profile">
            <div className="user-avatar">{userInitials}</div>

            <div className="user-info">
              <strong>{user.full_name}</strong>
              <span>{user.email}</span>
            </div>

            <button
              className="logout-button"
              type="button"
              onClick={handleLogout}
              title="Log out"
              aria-label="Log out"
              style={{
                border: 'none',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                font: 'inherit',
                padding: '6px',
              }}
            >
              Log out
            </button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>{activePage}</strong>
          </div>

          <div className="topbar-right">
            <span className="status-indicator">
              <span></span> AI Assistant Ready
            </span>

            <button
              className="notification-button"
              aria-label="Notifications"
            >
              !
              <i></i>
            </button>

            <div className="top-avatar">{userInitials}</div>
          </div>
        </header>

        <div className="page-container">
          {/* DASHBOARD */}
          {activePage === 'Dashboard' && (
            <>
              <section className="welcome-section">
                <div>
                  <p className="eyebrow">YOUR PROFESSIONAL GROWTH</p>
                  <h1>Good to see you! <span>*</span></h1>
                  <p className="welcome-description">
                    Your AI networking assistant is ready to help you build
                    meaningful connections.
                  </p>
                </div>

                <button
                  className="primary-button"
                  onClick={() => setActivePage('Find Connections')}
                >
                  <span>*</span> Find connections
                </button>
              </section>

              <section className="stats-grid">
                <div className="stat-card">
                  <div className="stat-top">
                    <span>Connections discovered</span>
                    <span className="stat-icon lavender">◎</span>
                  </div>
                  <h2>{connections.length}</h2>
                  <p>Based on your saved profile</p>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Messages generated</span>
                    <span className="stat-icon blue-bg">✉</span>
                  </div>
                  <h2>{messagesGenerated}</h2>
                  <p>Messages prepared in this browser</p>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Connection requests</span>
                    <span className="stat-icon green-bg">↗</span>
                  </div>
                  <h2>0</h2>
                  <p>Not sent automatically by Netwise</p>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Profile completeness</span>
                    <span className="stat-icon orange-bg">◈</span>
                  </div>
                  <h2>{completenessPercentage}%</h2>
                  <p>
                    {completenessPercentage === 100
                      ? 'All profile sections completed'
                      : 'Complete your profile information'}
                  </p>
                </div>
              </section>

              <section className="content-grid">
                <div className="panel recommendations-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Recommended connections</h2>
                      <p>People who match your career interests</p>
                    </div>

                    <button
                      className="text-button"
                      onClick={() => setActivePage('Find Connections')}
                    >
                      View all -{'>'}
                    </button>
                  </div>

                  <div className="connection-list">
                    {isLoadingConnections ? (
                      <p className="empty-state">
                        Loading recommendations...
                      </p>
                    ) : recommendationError ? (
                      <p className="empty-state">{recommendationError}</p>
                    ) : connections.length > 0 ? (
                      connections.map((person) => renderConnection(person))
                    ) : (
                      <p className="empty-state">
                        No recommendations available. Save your profile first.
                      </p>
                    )}
                  </div>
                </div>

                <div className="panel activity-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Recent activity</h2>
                      <p>Your networking progress</p>
                    </div>
                  </div>

                  <div className="activity-list">
                    {activities.length > 0 ? (
                      activities.slice(0, 3).map((activity) => (
                        <div className="activity-item" key={activity.id}>
                          <span
                            className={`activity-dot ${
                              activity.type === 'message_generated'
                                ? 'blue-dot'
                                : 'purple-dot'
                            }`}
                          ></span>

                          <div>
                            <strong>{activity.title}</strong>
                            <p>{activity.description}</p>
                            <small>
                              {formatActivityTime(activity.timestamp)}
                            </small>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="empty-state">
                        Your message-generation activity will appear here.
                      </p>
                    )}
                  </div>
                </div>
              </section>

              <section className="quick-start panel">
                <div className="quick-start-icon">*</div>

                <div>
                  <h2>Ready to grow your network?</h2>
                  <p>Start by adding your LinkedIn profile and career goals.</p>
                </div>

                <button
                  className="primary-button"
                  onClick={() => setActivePage('My Profile')}
                >
                  Set up my profile -{'>'}
                </button>
              </section>
            </>
          )}

          {/* MY PROFILE */}
          {activePage === 'My Profile' && (
            <section className="inner-page">
              <p className="eyebrow">PERSONAL INFORMATION</p>
              <h1>My Profile</h1>

              <p className="welcome-description">
                Add your LinkedIn details and career goals to help the AI
                understand your professional interests.
              </p>

              <div className="panel form-panel">
                <h2>LinkedIn profile details</h2>

                <p className="form-description">
                  Copy and paste your profile information below.
                </p>

                <label htmlFor="profile">Profile information</label>

                <textarea
                  id="profile"
                  rows="8"
                  value={profile}
                  onChange={(e) => setProfile(e.target.value)}
                  placeholder="Paste your LinkedIn headline, About section, skills, education, and experience..."
                />

                <label htmlFor="careerGoal">Career goals</label>

                <textarea
                  id="careerGoal"
                  rows="4"
                  value={careerGoal}
                  onChange={(e) => setCareerGoal(e.target.value)}
                  placeholder="Example: Looking for AI/ML internships and fresher roles in software development..."
                />

                <label htmlFor="preferredRoles">Preferred roles</label>

                <textarea
                  id="preferredRoles"
                  rows="3"
                  value={preferredRoles}
                  onChange={(e) => setPreferredRoles(e.target.value)}
                  placeholder="Example: Data Analyst, Junior Data Scientist, AI Engineer, Business Analyst"
                />

                <p className="form-description">
                  Enter multiple roles separated by commas.
                </p>

                <button
                  className="primary-button"
                  onClick={handleSaveProfile}
                  disabled={isSavingProfile || isLoadingProfile}
                >
                  {isLoadingProfile
                    ? 'Loading profile...'
                    : isSavingProfile
                      ? 'Saving...'
                      : profileId
                        ? 'Update profile details'
                        : 'Save profile details'}
                </button>

                {profileStatus && (
                  <p
                    role="status"
                    style={{
                      marginTop: '14px',
                      color:
                        profileStatusType === 'success' ? 'green' : 'red',
                    }}
                  >
                    {profileStatus}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* FIND CONNECTIONS */}
          {activePage === 'Find Connections' && (
            <section className="inner-page">
              <p className="eyebrow">EXPAND YOUR NETWORK</p>
              <h1>Find connections</h1>

              <p className="welcome-description">
                Discover professionals who align with your career goals.
              </p>

              <div className="search-box">
                <span>⌕</span>

                <input
                  type="text"
                  placeholder="Search by name, role or company..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="panel connection-results">
                <div className="panel-heading">
                  <div>
                    <h2>Suggested professionals</h2>
                    <p>
                      Recommendations generated from your saved profile
                    </p>
                  </div>

                  <span className="result-count">
                    {isLoadingConnections
                      ? 'Loading...'
                      : `${filteredConnections.length} results`}
                  </span>
                </div>

                {isLoadingConnections ? (
                  <p className="empty-state">
                    Loading recommendations...
                  </p>
                ) : recommendationError ? (
                  <p className="empty-state">{recommendationError}</p>
                ) : (
                  <>
                    {filteredConnections.map((person) =>
                      renderConnection(person)
                    )}

                    {filteredConnections.length === 0 && (
                      <p className="empty-state">
                        No matching professionals found.
                      </p>
                    )}
                  </>
                )}

                <p className="disclaimer">
                  Demo recommendations use fictional sample professionals.
                  Match scores are calculated by a basic skill-matching
                  algorithm, not live LinkedIn data.
                </p>
              </div>
            </section>
          )}

          {/* MESSAGE GENERATOR */}
          {activePage === 'Message Generator' && (
            <section className="inner-page">
              <p className="eyebrow">PERSONALIZED OUTREACH</p>
              <h1>Message Generator</h1>

              <p className="welcome-description">
                Create thoughtful connection messages for your professional
                networking.
              </p>

              <div className="panel message-panel">
                <div
                  className="message-customization"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '16px',
                    marginBottom: '22px',
                  }}
                >
                  <div className="form-group">
                    <label htmlFor="messageType">Message type</label>

                    <select
                      id="messageType"
                      value={messageType}
                      onChange={(e) => setMessageType(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '12px',
                        border: '1px solid #d9dce5',
                        borderRadius: '8px',
                        background: '#fff',
                        font: 'inherit',
                      }}
                    >
                      <option value="Recruiter Outreach">
                        Recruiter outreach
                      </option>

                      <option value="Professional Networking">
                        Professional networking
                      </option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="messageTone">Message tone</label>

                    <select
                      id="messageTone"
                      value={messageTone}
                      onChange={(e) => setMessageTone(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '12px',
                        border: '1px solid #d9dce5',
                        borderRadius: '8px',
                        background: '#fff',
                        font: 'inherit',
                      }}
                    >
                      <option value="Professional">Professional</option>
                      <option value="Friendly">Friendly</option>
                      <option value="Confident">Confident</option>
                    </select>
                  </div>

                  <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="connectionReason">
                      Why do you want to connect? (optional)
                    </label>

                    <textarea
                      id="connectionReason"
                      rows="3"
                      value={connectionReason}
                      onChange={(e) => setConnectionReason(e.target.value)}
                      placeholder="Example: I would love to learn about your experience in AI recruitment."
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div style={{ gridColumn: '1 / -1' }}>
                    <button
                      className="primary-button"
                      type="button"
                      onClick={() => generatePersonalizedMessage()}
                    >
                      Generate personalized message
                    </button>
                  </div>
                </div>

                <div className="panel-heading">
                  <div>
                    <h2>Connection request message</h2>
                    <p>
                      Message for {selectedPerson.name} | {selectedPerson.company}
                    </p>
                  </div>

                  <span className="ai-tag">* AI ASSISTED</span>
                </div>

                <textarea
                  className="message-editor"
                  rows="8"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Select a professional from Find Connections to generate a message..."
                />

                <div className="message-footer">
                  <span>{message.length} characters</span>

                  <button
                    className="primary-button"
                    disabled={!message.trim()}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(message)
                        alert('Message copied to clipboard!')
                      } catch {
                        alert(
                          'Unable to copy. Please copy the message manually.'
                        )
                      }
                    }}
                  >
                    Copy message
                  </button>
                </div>

                <p className="disclaimer">
                  Review and personalize the message before sending it through
                  LinkedIn.
                </p>
              </div>
            </section>
          )}

          {/* ACTIVITY */}
          {activePage === 'Activity' && (
            <section className="inner-page">
              <p className="eyebrow">NETWORKING OVERVIEW</p>
              <h1>Activity</h1>

              <p className="welcome-description">
                Keep track of your professional networking journey.
              </p>

              <div className="stats-grid">
                <div className="stat-card">
                  <span>Connections discovered</span>
                  <h2>{connections.length}</h2>
                </div>

                <div className="stat-card">
                  <span>Messages generated</span>
                  <h2>{messagesGenerated}</h2>
                </div>

                <div className="stat-card">
                  <span>Requests sent</span>
                  <h2>0</h2>
                  <p>Netwise does not send LinkedIn requests</p>
                </div>

                <div className="stat-card">
                  <span>Pending responses</span>
                  <h2>0</h2>
                </div>
              </div>

              <div className="panel activity-panelfull-panel">
                <h2>Networking timeline</h2>

                <p className="form-description">
                  Your recent networking actions will appear here.
                </p>

                <div className="activity-list">
                  {activities.length > 0 ? (
                    activities.map((activity) => (
                      <div className="activity-item" key={activity.id}>
                        <span
                          className={`activity-dot ${
                            activity.type === 'message_generated'
                              ? 'blue-dot'
                              : 'purple-dot'
                          }`}
                        ></span>

                        <div>
                          <strong>{activity.title}</strong>
                          <p>{activity.description}</p>
                          <small>
                            {formatActivityTime(activity.timestamp)}
                          </small>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="empty-state">
                      No activity yet. Generate a personalized message to
                      start your timeline.
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          <footer className="footer">
            <span>© 2026 Netwise AI</span>
            <span>Built for meaningful professional connections.</span>
          </footer>
        </div>
      </main>
    </div>
  )
}

export default App