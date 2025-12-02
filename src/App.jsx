import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  PenTool,
  MousePointer2,
  Ruler,
  Map as MapIcon,
  Box,
  Trash2,
  Save,
  Upload,
  MessageSquare,
  Layers,
  ZoomIn,
  ZoomOut,
  CheckCircle2,
  AlertCircle,
  Warehouse,
  Hammer,
  Share2,
  Users,
  LogOut,
  Cloud,
  Hand // Import Hand icon
} from 'lucide-react';

// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithCustomToken
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot,
  collection
} from 'firebase/firestore';

// --- Utility Functions ---

const getDistance = (p1, p2) => {
  return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
};

const formatNumber = (num) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(num || 0);
const formatCurrency = (num) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(num || 0);

// --- Firebase Configuration & Init ---
// --- Firebase Configuration & Init ---
// Config moved to top

// --- Main Component ---

export default function App() {
  // -- Auth & Project State --
  const [user, setUser] = useState(null);
  const [projectId, setProjectId] = useState(null); // If null, show lobby
  const [joinIdInput, setJoinIdInput] = useState('');
  const [syncStatus, setSyncStatus] = useState('offline'); // offline, syncing, saved

  // -- App State --
  const [mode, setMode] = useState('select');
  const [elements, setElements] = useState([]);
  const [comments, setComments] = useState([]);

  // Project Settings
  const [scale, setScale] = useState(50);
  const [floorHeight, setFloorHeight] = useState(6);
  const [structureType, setStructureType] = useState('steel'); // Default to steel for Arena
  const [bgImage, setBgImage] = useState(null);
  const [opacity, setOpacity] = useState(0.5);

  // Interaction State
  const [currentPoints, setCurrentPoints] = useState([]);
  const [hoverPos, setHoverPos] = useState({ x: 0, y: 0 });
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [activeCommentId, setActiveCommentId] = useState(null);

  // Panning State
  const [isPanning, setIsPanning] = useState(false);
  const [lastMousePos, setLastMousePos] = useState({ x: 0, y: 0 });

  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);

  // --- 1. Authentication ---
  useEffect(() => {
    const initAuth = async () => {
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        await signInWithCustomToken(auth, __initial_auth_token);
      } else {
        await signInAnonymously(auth);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  // --- 2. Firestore Sync (Read) ---
  useEffect(() => {
    if (!user || !projectId) return;

    // Path: artifacts/{appId}/public/data/projects/{projectId}
    const projectRef = doc(db, 'artifacts', appId, 'public', 'data', 'projects', projectId);

    const unsubscribe = onSnapshot(projectRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.elements) setElements(data.elements);
        if (data.comments) setComments(data.comments);
        if (data.settings) {
          setScale(data.settings.scale || 50);
          setFloorHeight(data.settings.floorHeight || 6);
          setStructureType(data.settings.structureType || 'steel');
          setBgImage(data.settings.bgImage || null);
        }
        setSyncStatus('saved');
      }
    }, (error) => {
      console.error("Sync error:", error);
      setSyncStatus('error');
    });

    return () => unsubscribe();
  }, [user, projectId]);

  // --- 3. Firestore Save (Write) ---
  const saveProject = async () => {
    if (!user || !projectId) return;
    setSyncStatus('syncing');

    const projectRef = doc(db, 'artifacts', appId, 'public', 'data', 'projects', projectId);

    let settingsToSave = { scale, floorHeight, structureType, bgImage };

    if (bgImage && bgImage.length > 900000) {
      console.warn("Image too large to sync. Syncing vectors only.");
      settingsToSave = { scale, floorHeight, structureType, bgImage: null };
    }

    try {
      await setDoc(projectRef, {
        elements,
        comments,
        settings: settingsToSave,
        lastUpdated: new Date().toISOString(),
        authorId: user.uid
      }, { merge: true });
      setSyncStatus('saved');
    } catch (e) {
      console.error("Save failed", e);
      setSyncStatus('error');
    }
  };

  useEffect(() => {
    if (!projectId) return;
    const timer = setTimeout(() => {
      saveProject();
    }, 2000);
    return () => clearTimeout(timer);
  }, [elements, comments, scale, floorHeight, structureType, bgImage]);


  // --- Handlers ---

  const handleCreateProject = () => {
    const randomId = 'ARENA-' + Math.floor(1000 + Math.random() * 9000);
    setProjectId(randomId);
    setElements([]);
    setComments([]);
    setBgImage(null);
  };

  const handleJoinProject = () => {
    if (joinIdInput.trim().length > 0) {
      setProjectId(joinIdInput.trim().toUpperCase());
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setBgImage(event.target.result);
        setMode('calibrate');
      };
      reader.readAsDataURL(file);
    }
  };

  // -- Mouse Handlers for Panning & Interaction --

  const handleMouseDown = (e) => {
    if (mode === 'hand') {
      setIsPanning(true);
      setLastMousePos({ x: e.clientX, y: e.clientY });
    }
  };

  const handleMouseUp = () => {
    if (mode === 'hand') {
      setIsPanning(false);
    }
  };

  const handleMouseMove = (e) => {
    if (!canvasRef.current) return;

    // Handle Panning
    if (isPanning && mode === 'hand') {
      const dx = e.clientX - lastMousePos.x;
      const dy = e.clientY - lastMousePos.y;
      setPanOffset(prev => ({ x: prev.x + dx, y: prev.y + dy }));
      setLastMousePos({ x: e.clientX, y: e.clientY });
      return; // Skip other hover logic while panning
    }

    // Normal Hover Logic
    const rect = canvasRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left - panOffset.x) / zoom;
    const y = (e.clientY - rect.top - panOffset.y) / zoom;
    setHoverPos({ x, y });
  };

  const handleCanvasClick = (e) => {
    // Prevent clicking actions if we were just panning or if in hand mode
    if (mode === 'hand') return;
    if (!canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left - panOffset.x) / zoom;
    const y = (e.clientY - rect.top - panOffset.y) / zoom;

    if (mode === 'wall') {
      if (currentPoints.length === 0) {
        setCurrentPoints([{ x, y }]);
      } else {
        const start = currentPoints[0];
        const newWall = {
          id: Date.now(),
          type: 'wall',
          start,
          end: { x, y },
          thickness: 0.2
        };
        setElements(prev => [...prev, newWall]);
        setCurrentPoints([{ x, y }]);
      }
    } else if (mode === 'room') {
      if (currentPoints.length === 0) {
        setCurrentPoints([{ x, y }]);
      } else {
        const start = currentPoints[0];
        const width = x - start.x;
        const height = y - start.y;
        const newRoom = {
          id: Date.now(),
          type: 'room',
          x: width > 0 ? start.x : x,
          y: height > 0 ? start.y : y,
          width: Math.abs(width),
          height: Math.abs(height),
          label: 'Zone'
        };
        setElements(prev => [...prev, newRoom]);
        setCurrentPoints([]);
      }
    } else if (mode === 'calibrate') {
      if (currentPoints.length === 0) {
        setCurrentPoints([{ x, y }]);
      } else {
        const start = currentPoints[0];
        const distancePx = getDistance(start, { x, y });
        const meters = parseFloat(prompt("How many meters is this distance in the real world?", "10"));
        if (meters && !isNaN(meters)) {
          setScale(distancePx / meters);
          setMode('select');
        }
        setCurrentPoints([]);
      }
    } else if (mode === 'comment') {
      const text = prompt("Enter design feedback:");
      if (text) {
        const newComment = {
          id: Date.now(),
          x,
          y,
          text,
          resolved: false,
          author: 'Stakeholder'
        };
        setComments(prev => [...prev, newComment]);
        setMode('select');
      }
    }
  };

  const handleReset = () => {
    // eslint-disable-next-line no-restricted-globals
    if (confirm("Clear all drawings? This will update for everyone.")) {
      setElements([]);
      setComments([]);
    }
  };

  // --- Calculations ---
  const metrics = useMemo(() => {
    let totalWallLength = 0;
    let totalFloorArea = 0;

    (elements || []).forEach(el => {
      if (el.type === 'wall') {
        totalWallLength += getDistance(el.start, el.end) / scale;
      } else if (el.type === 'room') {
        totalFloorArea += (el.width / scale) * (el.height / scale);
      }
    });

    const totalVolume = totalFloorArea * floorHeight;
    let concreteVolume = 0;
    let costIndexPerSqm = 0;
    let description = "";

    if (structureType === 'concrete') {
      concreteVolume = (totalWallLength * floorHeight * 0.2);
      costIndexPerSqm = 1200;
      description = "Heavy masonry/concrete. Durable but expensive for large spans.";
    } else if (structureType === 'steel') {
      concreteVolume = (totalWallLength * floorHeight * 0.05);
      costIndexPerSqm = 750;
      description = "Steel Clear-Span. Ideal for arenas. Low concrete use.";
    } else if (structureType === 'fabric') {
      concreteVolume = (totalWallLength * 0.5 * 0.4);
      costIndexPerSqm = 450;
      description = "Tension Fabric. Lowest cost. Best natural light.";
    }

    const estimatedCost = totalFloorArea * costIndexPerSqm;

    return { totalWallLength, totalFloorArea, totalVolume, concreteVolume, estimatedCost, description };
  }, [elements, scale, floorHeight, structureType]);

  const renderGrid = () => {
    const gridSize = scale * 1;
    return (
      <defs>
        <pattern id="grid" width={gridSize} height={gridSize} patternUnits="userSpaceOnUse">
          <path d={`M ${gridSize} 0 L 0 0 0 ${gridSize}`} fill="none" stroke="#e5e7eb" strokeWidth="0.5" />
        </pattern>
      </defs>
    );
  };

  // --- Views ---

  if (!projectId) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-lg border border-slate-200 p-8">
          <div className="flex justify-center mb-6">
            <div className="bg-blue-600 p-3 rounded-xl">
              <MapIcon className="text-white w-8 h-8" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-center text-slate-900 mb-2">GeoStructure Architect</h1>
          <p className="text-center text-slate-500 mb-8">Collaborative Blueprint & Cost Analysis</p>

          <div className="space-y-4">
            <button
              onClick={handleCreateProject}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-3 rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <MapIcon size={18} /> Start New Project
            </button>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-white text-slate-500">Or join existing</span>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Enter Project ID (e.g. ARENA-123)"
                className="flex-1 border border-slate-300 rounded-lg px-4 py-2 uppercase placeholder:normal-case"
                value={joinIdInput}
                onChange={(e) => setJoinIdInput(e.target.value)}
              />
              <button
                onClick={handleJoinProject}
                className="bg-slate-800 hover:bg-slate-900 text-white px-4 rounded-lg font-medium"
              >
                Join
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Calculate cursor style
  let cursorStyle = 'crosshair';
  if (mode === 'select') cursorStyle = 'default';
  if (mode === 'hand') cursorStyle = isPanning ? 'grabbing' : 'grab';

  return (
    <div className="flex flex-col h-screen bg-slate-50 font-sans text-slate-800 overflow-hidden">
      {/* Header */}
      <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 shadow-sm z-20">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 cursor-pointer" onClick={() => setProjectId(null)}>
            <div className="bg-blue-600 p-2 rounded-lg">
              <MapIcon className="text-white w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-lg text-slate-900 leading-tight">GeoStructure</h1>
              <p className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">Pro • ID: {projectId}</p>
            </div>
          </div>

          <div className="h-8 w-px bg-slate-200 mx-2 hidden md:block"></div>

          <div className="hidden md:flex items-center gap-2 text-xs bg-slate-100 px-3 py-1.5 rounded-full">
            <Cloud size={12} className={syncStatus === 'syncing' ? 'text-blue-500 animate-pulse' : syncStatus === 'error' ? 'text-red-500' : 'text-green-500'} />
            <span className="text-slate-600 capitalize">{syncStatus === 'syncing' ? 'Saving...' : 'Cloud Synced'}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              navigator.clipboard.writeText(projectId);
              alert("Project ID copied to clipboard: " + projectId);
            }}
            className="flex items-center gap-2 text-sm text-blue-700 bg-blue-50 px-3 py-2 rounded-lg hover:bg-blue-100 transition-colors"
          >
            <Share2 size={16} /> <span className="hidden sm:inline">Share ID</span>
          </button>
          <button onClick={() => setProjectId(null)} className="text-slate-400 hover:text-slate-600 p-2">
            <LogOut size={20} />
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar Tools */}
        <aside className="w-16 bg-white border-r border-slate-200 flex flex-col items-center py-4 gap-4 z-10 shadow-sm">
          <ToolButton
            icon={<MousePointer2 size={20} />}
            active={mode === 'select'}
            onClick={() => setMode('select')}
            label="Select"
          />
          <ToolButton
            icon={<Hand size={20} />}
            active={mode === 'hand'}
            onClick={() => setMode('hand')}
            label="Pan Tool"
          />
          <div className="w-8 h-px bg-slate-200" />
          <ToolButton
            icon={<PenTool size={20} />}
            active={mode === 'wall'}
            onClick={() => setMode('wall')}
            label="Draw Wall"
          />
          <ToolButton
            icon={<Box size={20} />}
            active={mode === 'room'}
            onClick={() => setMode('room')}
            label="Draw Room"
          />
          <ToolButton
            icon={<Ruler size={20} />}
            active={mode === 'calibrate'}
            onClick={() => setMode('calibrate')}
            label="Calibrate Scale"
          />
          <ToolButton
            icon={<MessageSquare size={20} />}
            active={mode === 'comment'}
            onClick={() => setMode('comment')}
            label="Add Comment"
          />
          <div className="flex-1" />
          <ToolButton
            icon={<Trash2 size={20} />}
            onClick={handleReset}
            label="Clear All"
            color="text-red-500 hover:bg-red-50"
          />
        </aside>

        {/* Main Canvas Area */}
        <main className="flex-1 relative bg-slate-100 overflow-hidden" style={{ cursor: cursorStyle }}>
          {/* Floating Map Controls */}
          <div className="absolute top-4 left-4 z-10 flex flex-col gap-2">
            <div className="bg-white p-2 rounded-md shadow-md border border-slate-200 w-48">
              <p className="text-xs font-bold mb-2 text-slate-500 uppercase tracking-wider">Site Context</p>
              <input
                type="file"
                accept="image/*"
                ref={fileInputRef}
                className="hidden"
                onChange={handleFileUpload}
              />
              <button
                onClick={() => fileInputRef.current.click()}
                className="w-full flex items-center justify-center gap-2 text-sm bg-blue-50 text-blue-700 py-2 rounded hover:bg-blue-100 transition-colors mb-2"
              >
                <Upload size={14} /> Import Map
              </button>
              {bgImage && (
                <div className="flex items-center gap-2">
                  <Layers size={14} className="text-slate-400" />
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.1"
                    value={opacity}
                    onChange={(e) => setOpacity(parseFloat(e.target.value))}
                    className="w-24 accent-blue-600"
                  />
                </div>
              )}
              <p className="text-[10px] text-slate-400 mt-1 leading-tight">
                Note: Large images may not sync to other users.
              </p>
            </div>
          </div>

          <div className="absolute bottom-4 left-4 z-10 flex items-center gap-1 bg-white p-1 rounded-md shadow border border-slate-200">
            <button className="p-2 hover:bg-slate-100 rounded" onClick={() => setZoom(z => Math.max(0.5, z - 0.1))}><ZoomOut size={16} /></button>
            <span className="text-xs w-12 text-center font-mono">{Math.round(zoom * 100)}%</span>
            <button className="p-2 hover:bg-slate-100 rounded" onClick={() => setZoom(z => Math.min(3, z + 0.1))}><ZoomIn size={16} /></button>
          </div>

          <div
            ref={canvasRef}
            className="w-full h-full relative"
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onClick={handleCanvasClick}
            onMouseMove={handleMouseMove}
          >
            <div
              className="origin-top-left transition-transform duration-75 ease-linear"
              style={{ transform: `scale(${zoom}) translate(${panOffset.x}px, ${panOffset.y}px)` }}
            >
              {bgImage && (
                <img
                  src={bgImage}
                  alt="Site Context"
                  className="absolute top-0 left-0 pointer-events-none select-none"
                  style={{ opacity: opacity, maxWidth: 'none' }}
                />
              )}

              <svg width="2000" height="2000" className="absolute top-0 left-0 overflow-visible">
                {renderGrid()}
                <rect width="100%" height="100%" fill="url(#grid)" />

                {(elements || []).map(el => {
                  if (el.type === 'wall') {
                    return (
                      <g key={el.id}>
                        <line
                          x1={el.start.x}
                          y1={el.start.y}
                          x2={el.end.x}
                          y2={el.end.y}
                          stroke={structureType === 'fabric' ? '#f97316' : '#1e293b'}
                          strokeWidth={el.thickness * scale}
                          strokeLinecap="round"
                        />
                        <text
                          x={(el.start.x + el.end.x) / 2}
                          y={(el.start.y + el.end.y) / 2 - 10}
                          textAnchor="middle"
                          fill="#64748b"
                          fontSize="12"
                          className="select-none pointer-events-none"
                        >
                          {formatNumber(getDistance(el.start, el.end) / scale)}m
                        </text>
                      </g>
                    );
                  } else if (el.type === 'room') {
                    return (
                      <g key={el.id}>
                        <rect
                          x={el.x}
                          y={el.y}
                          width={el.width}
                          height={el.height}
                          fill={structureType === 'fabric' ? 'rgba(249, 115, 22, 0.1)' : 'rgba(59, 130, 246, 0.1)'}
                          stroke={structureType === 'fabric' ? '#f97316' : '#3b82f6'}
                          strokeWidth="2"
                        />
                        <text
                          x={el.x + el.width / 2}
                          y={el.y + el.height / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill={structureType === 'fabric' ? '#c2410c' : '#1d4ed8'}
                          fontWeight="bold"
                          className="select-none pointer-events-none"
                        >
                          {formatNumber((el.width / scale) * (el.height / scale))} m²
                        </text>
                      </g>
                    );
                  }
                  return null;
                })}

                {mode === 'wall' && currentPoints.length > 0 && (
                  <line
                    x1={currentPoints[0].x}
                    y1={currentPoints[0].y}
                    x2={hoverPos.x}
                    y2={hoverPos.y}
                    stroke="#3b82f6"
                    strokeWidth="2"
                    strokeDasharray="5,5"
                  />
                )}
                {mode === 'room' && currentPoints.length > 0 && (
                  <rect
                    x={Math.min(currentPoints[0].x, hoverPos.x)}
                    y={Math.min(currentPoints[0].y, hoverPos.y)}
                    width={Math.abs(hoverPos.x - currentPoints[0].x)}
                    height={Math.abs(hoverPos.y - currentPoints[0].y)}
                    fill="rgba(59, 130, 246, 0.1)"
                    stroke="#3b82f6"
                    strokeWidth="1"
                    strokeDasharray="5,5"
                  />
                )}
                {mode === 'calibrate' && currentPoints.length > 0 && (
                  <line
                    x1={currentPoints[0].x}
                    y1={currentPoints[0].y}
                    x2={hoverPos.x}
                    y2={hoverPos.y}
                    stroke="#ef4444"
                    strokeWidth="2"
                  />
                )}

                {(comments || []).map(c => (
                  <foreignObject key={c.id} x={c.x} y={c.y} width="200" height="100" className="overflow-visible">
                    <div
                      className={`group relative flex items-center ${c.resolved ? 'opacity-50' : 'opacity-100'}`}
                    >
                      <button
                        onClick={(e) => { e.stopPropagation(); setActiveCommentId(activeCommentId === c.id ? null : c.id) }}
                        className={`w-8 h-8 rounded-full shadow-sm flex items-center justify-center border-2 ${c.resolved ? 'bg-green-100 border-green-500 text-green-600' : 'bg-yellow-100 border-yellow-500 text-yellow-600'}`}
                      >
                        {c.resolved ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      </button>

                      {(activeCommentId === c.id) && (
                        <div className="absolute top-full left-0 mt-2 w-64 bg-white rounded-lg shadow-xl border border-slate-200 p-3 z-50">
                          <p className="text-sm text-slate-700 mb-3">{c.text}</p>
                          <div className="flex justify-end gap-2">
                            <button
                              className="text-xs text-slate-500 hover:text-red-500"
                              onClick={(e) => {
                                e.stopPropagation();
                                setComments(prev => prev.filter(com => com.id !== c.id));
                              }}
                            >
                              Delete
                            </button>
                            <button
                              className="text-xs bg-slate-900 text-white px-2 py-1 rounded"
                              onClick={(e) => {
                                e.stopPropagation();
                                setComments(prev => prev.map(com => com.id === c.id ? { ...com, resolved: !com.resolved } : com));
                                setActiveCommentId(null);
                              }}
                            >
                              {c.resolved ? 'Reopen' : 'Resolve'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </foreignObject>
                ))}
              </svg>
            </div>
          </div>
        </main>

        {/* Analysis Panel */}
        <aside className="w-80 bg-white border-l border-slate-200 flex flex-col overflow-y-auto">
          <div className="p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <Box className="text-blue-600" size={18} />
              Building Metrics
            </h2>
            <p className="text-xs text-slate-500 mt-1">Real-time capability analysis</p>
          </div>

          <div className="p-4 space-y-6">
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-500 uppercase flex items-center gap-2">
                <Warehouse size={14} /> Structure Type
              </label>
              <div className="grid grid-cols-1 gap-2">
                <button
                  onClick={() => setStructureType('concrete')}
                  className={`text-left px-3 py-2 rounded border text-sm transition-colors ${structureType === 'concrete' ? 'border-blue-500 bg-blue-50 text-blue-700 font-medium' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  Standard Concrete / Masonry
                </button>
                <button
                  onClick={() => setStructureType('steel')}
                  className={`text-left px-3 py-2 rounded border text-sm transition-colors ${structureType === 'steel' ? 'border-blue-500 bg-blue-50 text-blue-700 font-medium' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  Steel Frame (Arena)
                </button>
                <button
                  onClick={() => setStructureType('fabric')}
                  className={`text-left px-3 py-2 rounded border text-sm transition-colors ${structureType === 'fabric' ? 'border-orange-500 bg-orange-50 text-orange-700 font-medium' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  Tension Fabric
                </button>
              </div>
              <p className="text-xs text-slate-500 italic bg-slate-50 p-2 rounded">
                {metrics.description}
              </p>
            </div>

            <div className="h-px bg-slate-100" />

            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-500 uppercase">Parameters</label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-xs text-slate-400 block mb-1">Avg Height (m)</span>
                  <input
                    type="number"
                    className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                    value={floorHeight}
                    onChange={(e) => setFloorHeight(Number(e.target.value))}
                  />
                </div>
                <div>
                  <span className="text-xs text-slate-400 block mb-1">Scale (px/m)</span>
                  <input
                    type="number"
                    className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-slate-50"
                    value={scale.toFixed(1)}
                    disabled
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <MetricCard
                label="Est. Construction Cost"
                value={formatCurrency(metrics.estimatedCost)}
                unit=""
                subtext="Rough shell estimation"
                highlight
              />
              <MetricCard
                label="Total Floor Area"
                value={formatNumber(metrics.totalFloorArea)}
                unit="m²"
                subtext="Gross internal area"
              />
              <MetricCard
                label="Est. Building Volume"
                value={formatNumber(metrics.totalVolume)}
                unit="m³"
                subtext="Air volume capacity"
              />
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div className="flex justify-between items-start mb-2">
                  <span className="text-sm font-medium text-slate-700 flex items-center gap-2">
                    <Hammer size={14} /> Est. Concrete Need
                  </span>
                </div>
                <div className="text-2xl font-bold text-slate-900">
                  {formatNumber(metrics.concreteVolume)} <span className="text-base font-normal text-slate-500">m³</span>
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  {structureType === 'concrete' ? 'Full wall volume calc.' : 'Foundations & Footings only.'}
                </p>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h3 className="text-sm font-medium text-slate-900 mb-3 flex items-center gap-2">
                <Users size={14} /> Stakeholder Feedback
              </h3>
              {(comments || []).length === 0 ? (
                <div className="text-center py-6 text-slate-400 text-sm bg-slate-50 rounded border border-dashed border-slate-200">
                  No comments yet. <br />Share Project ID to invite feedback.
                </div>
              ) : (
                <div className="space-y-2">
                  {(comments || []).map(c => (
                    <div key={c.id} className={`text-sm p-2 rounded border ${c.resolved ? 'bg-slate-50 border-slate-100 text-slate-400 line-through' : 'bg-yellow-50 border-yellow-100 text-slate-700'}`}>
                      {c.text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

// --- Subcomponents ---

function ToolButton({ icon, active, onClick, label, color }) {
  return (
    <div className="relative group">
      <button
        onClick={onClick}
        className={`p-3 rounded-xl transition-all duration-200 ${active
          ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
          : `text-slate-500 hover:bg-slate-100 ${color || ''}`
          }`}
      >
        {icon}
      </button>
      <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-800 text-white text-xs rounded opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 transition-opacity">
        {label}
      </div>
    </div>
  );
}

function MetricCard({ label, value, unit, subtext, highlight }) {
  return (
    <div className={`p-3 rounded-lg border shadow-sm ${highlight ? 'bg-blue-50 border-blue-200' : 'bg-white border-slate-200'}`}>
      <div className="flex justify-between items-start mb-1">
        <span className={`text-xs font-semibold uppercase tracking-wide ${highlight ? 'text-blue-700' : 'text-slate-500'}`}>{label}</span>
      </div>
      <div className={`text-2xl font-bold ${highlight ? 'text-blue-900' : 'text-slate-900'}`}>
        {value} <span className="text-base font-normal text-slate-500">{unit}</span>
      </div>
      {subtext && <p className={`text-xs mt-1 ${highlight ? 'text-blue-400' : 'text-slate-400'}`}>{subtext}</p>}
    </div>
  );
}