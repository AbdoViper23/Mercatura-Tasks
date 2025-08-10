'use client';

import React, { useState, useEffect } from 'react';
import { Gavel, Plus, Play, Square, Edit, DollarSign, List, Wallet } from 'lucide-react';
import { Actor, HttpAgent } from '@dfinity/agent';
import { idlFactory } from '../src/declarations/Auction_backend';

// Types matching the Candid interface
interface AuctionData {
  start_price: bigint;
  started: boolean;
  owner: string; // Principal as string
  winner: string; // Principal as string
  finished: boolean;
  token_url: string;
  max_price: bigint;
  balances: [string, bigint][]; // Array of [Principal, amount] tuples
  end_at: bigint;
}

// Result types matching Candid
type Result<T> = { Ok: T } | { Err: string };
type ResultVoid = { Ok: null } | { Err: string };

interface Notification {
  message: string;
  type: 'success' | 'error';
}

// Display interface for the frontend (converted from bigint)
interface DisplayAuction {
  id: number;
  start_price: number;
  current_bid: number;
  end_at: number;
  token_url: string;
  status: string;
  bidder_count: number;
  started: boolean;
  finished: boolean;
  owner: string;
  winner: string;
}

// Canister ID - Replace with your actual canister ID
const CANISTER_ID = process.env.NEXT_PUBLIC_AUCTION_CANISTER_ID || process.env.NEXT_PUBLIC_CANISTER_ID_AUCTION_BACKEND || 'your-canister-id-here';

// Determine network and host
const getNetworkConfig = () => {
  const isDevelopment = process.env.NODE_ENV === 'development';
  const network = process.env.NEXT_PUBLIC_DFX_NETWORK || (isDevelopment ? 'local' : 'ic');
  
  let host;
  if (network === 'local' || isDevelopment) {
    host = process.env.NEXT_PUBLIC_LOCAL_HOST || 'http://localhost:4943';
  } else {
    host = 'https://ic0.app';
  }
  
  return { network, host, isDevelopment };
};

// Create ICP Actor
const createActor = async () => {
  try {
    const { network, host, isDevelopment } = getNetworkConfig();
    
    console.log('Connecting to ICP:', { network, host, canisterId: CANISTER_ID });
    
    // Validate canister ID
    if (!CANISTER_ID || CANISTER_ID === 'your-canister-id-here') {
      throw new Error('Canister ID not configured. Please set NEXT_PUBLIC_AUCTION_CANISTER_ID in your environment variables.');
    }
    
    // Create an agent
    const agent = new HttpAgent({ host });

    // In development/local, fetch the root key
    if (network === 'local' || isDevelopment) {
      console.log('Fetching root key for local development...');
      await agent.fetchRootKey().catch(err => {
        console.warn('Could not fetch root key:', err);
        throw new Error('Failed to fetch root key. Is dfx running? Try: dfx start');
      });
    }

    // Create the actor
    const actor = Actor.createActor(idlFactory, {
      agent,
      canisterId: CANISTER_ID,
    });

    // Test the connection with a simple query
    console.log('Testing connection...');
    await actor.list();
    console.log('Connection successful!');

    return actor;
  } catch (error) {
    console.error('Failed to create actor:', error);
    
    const errorMessage = error instanceof Error ? error.message : String(error);
    
    // Provide specific error messages
    if (errorMessage.includes('canister_not_found')) {
      throw new Error(`Canister not found: ${CANISTER_ID}. Please check your canister ID and ensure it's deployed.`);
    } else if (errorMessage.includes('fetch root key')) {
      throw new Error('Failed to connect to local network. Please ensure dfx is running with: dfx start');
    } else if (errorMessage.includes('Connection refused')) {
      throw new Error('Cannot connect to local dfx. Please start dfx with: dfx start');
    }
    
    throw error instanceof Error ? error : new Error(String(error));
  }
};

export default function Home() {
  const [actor, setActor] = useState<any>(null);
  const [auctions, setAuctions] = useState<DisplayAuction[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('list');
  const [notification, setNotification] = useState<Notification | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // Form states
  const [newAuction, setNewAuction] = useState({
    start_price: '',
    end_at: '',
    token_url: ''
  });
  const [bidForm, setBidForm] = useState<{ [key: number]: string }>({});
  const [updateForm, setUpdateForm] = useState<{ [key: number]: string }>({});

  useEffect(() => {
    // Initialize ICP actor
    const initActor = async () => {
      try {
        setConnecting(true);
        setConnectionError(null);
        const icpActor = await createActor();
        setActor(icpActor);
        await loadAuctions(icpActor);
      } catch (error) {
        console.error('Failed to initialize actor:', error);
        const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
        setConnectionError('Failed to connect to ICP canister. Please check your configuration.');
      } finally {
        setConnecting(false);
      }
    };

    initActor();
  }, []);

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 5000);
  };

  // Convert AuctionData to DisplayAuction
  const convertAuctionData = (auctionData: AuctionData, index: number): DisplayAuction => {
    // Calculate current bid from max_price
    const current_bid = Number(auctionData.max_price);
    
    // Determine status
    let status = 'pending';
    if (auctionData.finished) {
      status = 'finished';
    } else if (auctionData.started) {
      status = 'active';
    }

    return {
      id: index + 1, // Use index as ID since the canister doesn't return IDs
      start_price: Number(auctionData.start_price),
      current_bid,
      end_at: Number(auctionData.end_at),
      token_url: auctionData.token_url,
      status,
      bidder_count: auctionData.balances.length,
      started: auctionData.started,
      finished: auctionData.finished,
      owner: auctionData.owner,
      winner: auctionData.winner
    };
  };

  const loadAuctions = async (actorInstance = actor) => {
    if (!actorInstance) return;
    
    setLoading(true);
    try {
      const auctionList: AuctionData[] = await actorInstance.list();
      console.log("list is {}",auctionList);
      const displayAuctions = auctionList.map(convertAuctionData);
      setAuctions(displayAuctions);
    } catch (error) {
      console.error('Failed to load auctions:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      showNotification(`Failed to load auctions: ${errorMessage}`, 'error');
    }
    setLoading(false);
  };

  const handleCreateAuction = async () => {
    if (!actor) return;
    
    if (!newAuction.start_price || !newAuction.end_at || !newAuction.token_url) {
      showNotification('Please fill in all fields', 'error');
      return;
    }

    setLoading(true);
    try {
      const startPrice = BigInt(newAuction.start_price);
      const endTimestamp = BigInt(new Date(newAuction.end_at).getTime());
      
      const result: Result<bigint> = await actor.new_auction(
        startPrice,
        endTimestamp,
        newAuction.token_url
      );
      
      if ('Ok' in result) {
        showNotification(`Auction created successfully with ID: ${Number(result.Ok)}`);
        setNewAuction({ start_price: '', end_at: '', token_url: '' });
        await loadAuctions();
      } else {
        showNotification(`Failed to create auction: ${result.Err}`, 'error');
      }
    } catch (error) {
      console.error('Failed to create auction:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      showNotification(`Failed to create auction: ${errorMessage}`, 'error');
    }
    setLoading(false);
  };

  const handleBid = async (auctionId: number) => {
    if (!actor || !bidForm[auctionId]) return;
    
    setLoading(true);
    try {
      const bidAmount = BigInt(bidForm[auctionId]);
      const result: Result<bigint> = await actor.bid(BigInt(auctionId - 1), bidAmount); // Convert to 0-based index
      
      if ('Ok' in result) {
        showNotification(`Bid placed successfully: ${Number(result.Ok)} tokens`);
        setBidForm({ ...bidForm, [auctionId]: '' });
        await loadAuctions();
      } else {
        showNotification(`Failed to place bid: ${result.Err}`, 'error');
      }
    } catch (error) {
      console.error('Failed to place bid:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      showNotification(`Failed to place bid: ${errorMessage}`, 'error');
    }
    setLoading(false);
  };

  const handleStartAuction = async (auctionId: number) => {
    if (!actor) return;
    
    setLoading(true);
    try {
      const result: ResultVoid = await actor.start(BigInt(auctionId - 1)); // Convert to 0-based index
      
      if ('Ok' in result) {
        showNotification('Auction started successfully');
        await loadAuctions();
      } else {
        showNotification(`Failed to start auction: ${result.Err}`, 'error');
      }
    } catch (error) {
      console.error('Failed to start auction:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      showNotification(`Failed to start auction: ${errorMessage}`, 'error');
    }
    setLoading(false);
  };

  const handleStopAuction = async (auctionId: number) => {
    if (!actor) return;
    
    setLoading(true);
    try {
      const result: ResultVoid = await actor.stop(BigInt(auctionId - 1)); // Convert to 0-based index
      
      if ('Ok' in result) {
        showNotification('Auction stopped successfully');
        await loadAuctions();
      } else {
        showNotification(`Failed to stop auction: ${result.Err}`, 'error');
      }
    } catch (error) {
      console.error('Failed to stop auction:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      showNotification(`Failed to stop auction: ${errorMessage}`, 'error');
    }
    setLoading(false);
  };

  const handleUpdateAuction = async (auctionId: number) => {
    if (!actor || !updateForm[auctionId]) return;
    
    setLoading(true);
    try {
      const result: ResultVoid = await actor.update(BigInt(auctionId - 1), updateForm[auctionId]); // Convert to 0-based index
      
      if ('Ok' in result) {
        showNotification('Auction updated successfully');
        setUpdateForm({ ...updateForm, [auctionId]: '' });
        await loadAuctions();
      } else {
        showNotification(`Failed to update auction: ${result.Err}`, 'error');
      }
    } catch (error) {
      console.error('Failed to update auction:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      showNotification(`Failed to update auction: ${errorMessage}`, 'error');
    }
    setLoading(false);
  };

  const handleWithdraw = async (auctionId: number) => {
    if (!actor) return;
    
    setLoading(true);
    try {
      const result: Result<bigint> = await actor.withdraw(BigInt(auctionId - 1)); // Convert to 0-based index
      
      if ('Ok' in result) {
        showNotification(`Withdrawn: ${Number(result.Ok)} tokens`);
        await loadAuctions();
      } else {
        showNotification(`Failed to withdraw: ${result.Err}`, 'error');
      }
    } catch (error) {
      console.error('Failed to withdraw:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      showNotification(`Failed to withdraw: ${errorMessage}`, 'error');
    }
    setLoading(false);
  };

  const formatTimeRemaining = (endAt: number) => {
    const now = Date.now();
    const remaining = endAt - now;
    
    if (remaining <= 0) return 'Ended';
    
    const hours = Math.floor(remaining / (1000 * 60 * 60));
    const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
    
    return `${hours}h ${minutes}m remaining`;
  };

  // Show connection error state
  if (connectionError) {
    const { network, host } = getNetworkConfig();
    
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 flex items-center justify-center">
        <div className="text-center bg-white/10 backdrop-blur-sm rounded-2xl p-8 border border-red-500/20 max-w-2xl mx-4">
          <div className="text-red-400 text-6xl mb-4">⚠️</div>
          <h2 className="text-2xl font-bold text-white mb-4">Connection Error</h2>
          <p className="text-red-300 mb-6">{connectionError}</p>
          
          <div className="bg-black/30 rounded-lg p-4 mb-6 text-left">
            <h3 className="text-white font-semibold mb-2">Debug Info:</h3>
            <div className="text-sm text-purple-300 space-y-1">
              <div>Network: <span className="text-white">{network}</span></div>
              <div>Host: <span className="text-white">{host}</span></div>
              <div>Canister ID: <span className="text-white">{CANISTER_ID}</span></div>
              <div>Environment: <span className="text-white">{process.env.NODE_ENV || 'production'}</span></div>
            </div>
          </div>
          
          <div className="text-sm text-purple-200 mb-6 text-left">
            <h4 className="font-semibold text-white mb-2">Troubleshooting:</h4>
            <ul className="space-y-1 text-left">
              <li>• Ensure your canister is deployed and running</li>
              <li>• For local development: run <code className="bg-black/30 px-1 rounded">dfx start</code></li>
              <li>• Verify your canister ID in environment variables</li>
              <li>• Check if you're on the correct network (local vs mainnet)</li>
            </ul>
          </div>
          
          <div className="flex gap-3 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="bg-purple-600 hover:bg-purple-700 text-white px-6 py-3 rounded-lg font-medium transition-colors"
            >
              Retry Connection
            </button>
            <button
              onClick={() => {
                const { network } = getNetworkConfig();
                if (network === 'local') {
                  window.open('http://localhost:4943/_/dashboard', '_blank');
                } else {
                  window.open(`https://dashboard.internetcomputer.org/canister/${CANISTER_ID}`, '_blank');
                }
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-medium transition-colors"
            >
              View Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Show connecting state
  if (connecting) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin w-16 h-16 border-4 border-purple-400 border-t-transparent rounded-full mx-auto mb-6"></div>
          <h2 className="text-2xl font-bold text-white mb-2">Connecting to ICP</h2>
          <p className="text-purple-300">Establishing connection to the auction canister...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900">
      {/* Header */}
      <div className="bg-black/20 backdrop-blur-sm border-b border-purple-500/20">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Gavel className="w-8 h-8 text-purple-400" />
              <h1 className="text-2xl font-bold text-white">ICP Auction House</h1>
            </div>
            <div className="text-purple-300 text-sm">
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${actor ? 'bg-green-400' : 'bg-red-400'}`}></div>
                {actor ? 'Connected to ICP Canister' : 'Not Connected'}
              </div>
              <div className="text-xs text-purple-400 mt-1">
                Network: {(() => {
                  const { network } = getNetworkConfig();
                  return network;
                })()}
              </div>
              {CANISTER_ID !== 'your-canister-id-here' && (
                <div className="text-xs text-purple-400">
                  ID: {CANISTER_ID.slice(0, 8)}...{CANISTER_ID.slice(-8)}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Notification */}
      {notification && (
        <div className={`fixed top-4 right-4 z-50 px-6 py-3 rounded-lg shadow-lg ${
          notification.type === 'success' 
            ? 'bg-green-500 text-white' 
            : 'bg-red-500 text-white'
        }`}>
          {notification.message}
        </div>
      )}

      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* Navigation Tabs */}
        <div className="flex gap-4 mb-8">
          <button
            onClick={() => setActiveTab('list')}
            className={`flex items-center gap-2 px-6 py-3 rounded-lg font-medium transition-all ${
              activeTab === 'list'
                ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/25'
                : 'bg-white/10 text-purple-200 hover:bg-white/20'
            }`}
          >
            <List className="w-4 h-4" />
            View Auctions
          </button>
          <button
            onClick={() => setActiveTab('create')}
            className={`flex items-center gap-2 px-6 py-3 rounded-lg font-medium transition-all ${
              activeTab === 'create'
                ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/25'
                : 'bg-white/10 text-purple-200 hover:bg-white/20'
            }`}
          >
            <Plus className="w-4 h-4" />
            Create Auction
          </button>
        </div>

        {/* Create Auction Tab */}
        {activeTab === 'create' && (
          <div className="bg-white/10 backdrop-blur-sm rounded-2xl p-8 border border-purple-500/20">
            <h2 className="text-2xl font-bold text-white mb-6">Create New Auction</h2>
            <div className="space-y-6">
              <div className="grid md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-purple-200 text-sm font-medium mb-2">
                    Starting Price (tokens)
                  </label>
                  <input
                    type="number"
                    value={newAuction.start_price}
                    onChange={(e) => setNewAuction({ ...newAuction, start_price: e.target.value })}
                    className="w-full px-4 py-3 bg-white/10 border border-purple-500/30 rounded-lg text-white placeholder-purple-300 focus:outline-none focus:border-purple-400"
                    placeholder="100"
                    required
                  />
                </div>
                <div>
                  <label className="block text-purple-200 text-sm font-medium mb-2">
                    End Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    value={newAuction.end_at}
                    onChange={(e) => setNewAuction({ ...newAuction, end_at: e.target.value })}
                    className="w-full px-4 py-3 bg-white/10 border border-purple-500/30 rounded-lg text-white focus:outline-none focus:border-purple-400"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-purple-200 text-sm font-medium mb-2">
                  Token/NFT URL
                </label>
                <input
                  type="url"
                  value={newAuction.token_url}
                  onChange={(e) => setNewAuction({ ...newAuction, token_url: e.target.value })}
                  className="w-full px-4 py-3 bg-white/10 border border-purple-500/30 rounded-lg text-white placeholder-purple-300 focus:outline-none focus:border-purple-400"
                  placeholder="https://example.com/token.jpg"
                  required
                />
              </div>
              <button
                onClick={handleCreateAuction}
                disabled={loading}
                className="w-full bg-gradient-to-r from-purple-600 to-pink-600 text-white py-3 px-6 rounded-lg font-medium hover:from-purple-700 hover:to-pink-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? 'Creating...' : 'Create Auction'}
              </button>
            </div>
          </div>
        )}

        {/* Auctions List Tab */}
        {activeTab === 'list' && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-2xl font-bold text-white">Auctions</h2>
              <button
                onClick={() => loadAuctions()}
                disabled={loading}
                className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
              >
                {loading ? 'Loading...' : 'Refresh'}
              </button>
            </div>

            {loading && auctions.length === 0 ? (
              <div className="text-center py-12">
                <div className="animate-spin w-8 h-8 border-2 border-purple-400 border-t-transparent rounded-full mx-auto mb-4"></div>
                <p className="text-purple-200">Loading auctions...</p>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {auctions.map((auction) => (
                  <div key={auction.id} className="bg-white/10 backdrop-blur-sm rounded-2xl p-6 border border-purple-500/20 hover:border-purple-400/40 transition-all">
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-medium text-purple-300">ID: {auction.id}</span>
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                        auction.status === 'active' 
                          ? 'bg-green-500/20 text-green-300' 
                          : auction.status === 'finished'
                          ? 'bg-blue-500/20 text-blue-300'
                          : 'bg-gray-500/20 text-gray-300'
                      }`}>
                        {auction.status}
                      </span>
                    </div>

                    <div className="mb-4">
                      <div className="relative w-full h-32 bg-purple-900/30 rounded-lg overflow-hidden">
                        <img 
                          src={auction.token_url} 
                          alt="NFT"
                          className="w-full h-full object-cover"
                          onError={(e: any) => {
                            e.target.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMzAwIiBoZWlnaHQ9IjIwMCIgdmlld0JveD0iMCAwIDMwMCAyMDAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHdpZHRoPSIzMDAiIGhlaWdodD0iMjAwIiBmaWxsPSIjNEMxRDk1Ii8+Cjx0ZXh0IHg9IjE1MCIgeT0iMTAwIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmaWxsPSIjQTc4NUZGIiBmb250LXNpemU9IjE2Ij5ORlQ8L3RleHQ+Cjwvc3ZnPg==';
                          }}
                        />
                      </div>
                    </div>

                    <div className="space-y-3 mb-4">
                      <div className="flex justify-between text-sm">
                        <span className="text-purple-300">Starting Price:</span>
                        <span className="text-white font-medium">{auction.start_price} tokens</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-purple-300">Current Bid:</span>
                        <span className="text-green-400 font-medium">{auction.current_bid} tokens</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-purple-300">Bidders:</span>
                        <span className="text-white">{auction.bidder_count}</span>
                      </div>
                      <div className="text-sm text-purple-300">
                        {formatTimeRemaining(auction.end_at)}
                      </div>
                    </div>

                    {/* Only show bid form for active auctions */}
                    {auction.status === 'active' && (
                      <div className="flex gap-2 mb-3">
                        <input
                          type="number"
                          value={bidForm[auction.id] || ''}
                          onChange={(e) => setBidForm({ ...bidForm, [auction.id]: e.target.value })}
                          placeholder={`Min: ${auction.current_bid + 1}`}
                          min={auction.current_bid + 1}
                          className="flex-1 px-3 py-2 bg-white/10 border border-purple-500/30 rounded text-white placeholder-purple-400 text-sm focus:outline-none focus:border-purple-400"
                        />
                        <button
                          onClick={() => handleBid(auction.id)}
                          disabled={loading || !bidForm[auction.id] || Number(bidForm[auction.id]) <= auction.current_bid}
                          className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded text-sm font-medium transition-colors disabled:opacity-50"
                        >
                          <DollarSign className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {/* Update Form - only for pending auctions */}
                    {auction.status === 'pending' && (
                      <div className="flex gap-2 mb-3">
                        <input
                          type="url"
                          value={updateForm[auction.id] || ''}
                          onChange={(e) => setUpdateForm({ ...updateForm, [auction.id]: e.target.value })}
                          placeholder="New token URL"
                          className="flex-1 px-3 py-2 bg-white/10 border border-purple-500/30 rounded text-white placeholder-purple-400 text-sm focus:outline-none focus:border-purple-400"
                        />
                        <button
                          onClick={() => handleUpdateAuction(auction.id)}
                          disabled={loading || !updateForm[auction.id]}
                          className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-medium transition-colors disabled:opacity-50"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => handleStartAuction(auction.id)}
                        disabled={loading || auction.started}
                        className="bg-purple-600 hover:bg-purple-700 text-white p-2 rounded text-sm transition-colors disabled:opacity-50"
                        title="Start Auction"
                      >
                        <Play className="w-4 h-4 mx-auto" />
                      </button>
                      <button
                        onClick={() => handleStopAuction(auction.id)}
                        disabled={loading || auction.finished || !auction.started}
                        className="bg-red-600 hover:bg-red-700 text-white p-2 rounded text-sm transition-colors disabled:opacity-50"
                        title="Stop Auction"
                      >
                        <Square className="w-4 h-4 mx-auto" />
                      </button>
                      <button
                        onClick={() => handleWithdraw(auction.id)}
                        disabled={loading || !auction.finished}
                        className="bg-yellow-600 hover:bg-yellow-700 text-white p-2 rounded text-sm transition-colors disabled:opacity-50"
                        title="Withdraw"
                      >
                        <Wallet className="w-4 h-4 mx-auto" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!loading && auctions.length === 0 && (
              <div className="text-center py-12 bg-white/5 rounded-2xl border border-purple-500/20">
                <Gavel className="w-16 h-16 text-purple-400 mx-auto mb-4 opacity-50" />
                <p className="text-purple-200 text-lg">No auctions found</p>
                <p className="text-purple-400 text-sm mt-2">Create your first auction to get started</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}