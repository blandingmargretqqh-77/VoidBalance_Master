import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface PortfolioData {
  id: string;
  name: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  timestamp: number;
  creator: string;
  isVerified?: boolean;
  decryptedValue?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [portfolios, setPortfolios] = useState<PortfolioData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingPortfolio, setCreatingPortfolio] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newPortfolioData, setNewPortfolioData] = useState({ name: "", value: "", description: "" });
  const [selectedPortfolio, setSelectedPortfolio] = useState<PortfolioData | null>(null);
  const [decryptedData, setDecryptedData] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [operationHistory, setOperationHistory] = useState<string[]>([]);
  const [rebalancingStats, setRebalancingStats] = useState({ total: 0, encrypted: 0, verified: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed." 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setPortfolios([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const portfoliosList: PortfolioData[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          portfoliosList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            timestamp: Number(businessData.timestamp),
            creator: businessData.creator,
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      setPortfolios(portfoliosList);
      updateStats(portfoliosList);
      addHistoryEntry(`Loaded ${portfoliosList.length} portfolios`);
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setPortfolios([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateStats = (data: PortfolioData[]) => {
    const encrypted = data.length;
    const verified = data.filter(p => p.isVerified).length;
    setRebalancingStats({ total: encrypted, encrypted, verified });
  };

  const addHistoryEntry = (entry: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setOperationHistory(prev => [`[${timestamp}] ${entry}`, ...prev.slice(0, 9)]);
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please connect your wallet" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initializing..." 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createPortfolio = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized." 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingPortfolio(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating portfolio with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      const portfolioValue = parseInt(newPortfolioData.value) || 0;
      const businessId = `portfolio-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, portfolioValue);
      const tx = await contract.createBusinessData(
        businessId,
        newPortfolioData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        Math.floor(Math.random() * 100),
        0,
        newPortfolioData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Portfolio created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      addHistoryEntry(`Created portfolio: ${newPortfolioData.name}`);
      await loadData();
      setShowCreateModal(false);
      setNewPortfolioData({ name: "", value: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingPortfolio(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized." 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        addHistoryEntry(`Decrypted verified data: ${storedValue}`);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      addHistoryEntry(`Decrypted new data: ${clearValue}`);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("No contract");
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "System is operational" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addHistoryEntry("Checked system availability");
      }
    } catch (error) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Availability check failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const filteredPortfolios = portfolios.filter(p => 
    p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing Ghost Portfolio...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>Ghost Portfolio Rebalancer</h1>
        </div>
        <div className="header-actions">
          <button 
            onClick={handleCheckAvailability} 
            className="available-btn"
          >
            Check System
          </button>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
            title={!isConnected ? "Connect wallet" : !isInitialized ? "FHEVM initializing" : ""}
          >
            + New Portfolio
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      {!isConnected && (
        <div className="connection-banner">
          <div className="banner-content">
            <span className="banner-icon">🔐</span>
            <div className="banner-text">
              <strong>Connect Wallet</strong> to initialize FHE SDK
            </div>
            <button 
              className="banner-close" 
              onClick={() => setShowConnectPrompt(false)}
            >
              ×
            </button>
          </div>
        </div>
      )}
      
      {showConnectPrompt && (
        <div className="modal-overlay">
          <div className="connect-prompt-modal">
            <div className="modal-header">
              <h2>Connect Wallet</h2>
              <button onClick={() => setShowConnectPrompt(false)} className="close-modal">×</button>
            </div>
            <div className="modal-body">
              <div className="connect-icon">🔐</div>
              <h3>Wallet Required</h3>
              <p>Connect your wallet to:</p>
              <div className="connect-steps">
                <div className="step">
                  <div className="step-number">1</div>
                  <div className="step-content">
                    <h4>Initialize FHE</h4>
                    <p>FHEVM auto-initializes after connection</p>
                  </div>
                </div>
                <div className="step">
                  <div className="step-number">2</div>
                  <div className="step-content">
                    <h4>Create Portfolios</h4>
                    <p>Encrypt portfolio data with FHE</p>
                  </div>
                </div>
                <div className="step">
                  <div className="step-number">3</div>
                  <div className="step-content">
                    <h4>Decrypt Data</h4>
                    <p>Verify encrypted data on-chain</p>
                  </div>
                </div>
              </div>
              <div className="wallet-connect-center">
                <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowConnectPrompt(false)} className="cancel-btn">Cancel</button>
            </div>
          </div>
        </div>
      )}
      
      <div className="main-content-container">
        <div className="left-panel">
          <div className="panel metal-panel">
            <h3>Rebalancing Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-label">Total Assets</div>
                <div className="stat-value">{rebalancingStats.total}</div>
              </div>
              <div className="stat-item">
                <div className="stat-label">FHE Encrypted</div>
                <div className="stat-value">{rebalancingStats.encrypted}</div>
              </div>
              <div className="stat-item">
                <div className="stat-label">Verified</div>
                <div className="stat-value">{rebalancingStats.verified}</div>
              </div>
            </div>
          </div>
          
          <div className="panel metal-panel">
            <h3>Real-time Dashboard</h3>
            <div className="dashboard-metrics">
              <div className="metric">
                <div className="metric-label">Ghost Nodes</div>
                <div className="metric-value">24/7</div>
              </div>
              <div className="metric">
                <div className="metric-label">Privacy Score</div>
                <div className="metric-value">99.7%</div>
              </div>
              <div className="metric">
                <div className="metric-label">Latency</div>
                <div className="metric-value">12ms</div>
              </div>
            </div>
            <div className="chart-placeholder">
              <div className="chart-bar" style={{ height: '80%' }}></div>
              <div className="chart-bar" style={{ height: '60%' }}></div>
              <div className="chart-bar" style={{ height: '90%' }}></div>
              <div className="chart-bar" style={{ height: '40%' }}></div>
              <div className="chart-bar" style={{ height: '70%' }}></div>
            </div>
          </div>
          
          <div className="panel metal-panel">
            <h3>Operation History</h3>
            <div className="history-list">
              {operationHistory.length === 0 ? (
                <p>No operations yet</p>
              ) : (
                operationHistory.map((entry, index) => (
                  <div key={index} className="history-entry">
                    {entry}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
        
        <div className="right-panel">
          <div className="section-header">
            <h2>Portfolio List</h2>
            <div className="header-actions">
              <div className="search-container">
                <input 
                  type="text" 
                  placeholder="Search portfolios..." 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="search-input"
                />
              </div>
              <button 
                onClick={loadData} 
                className="refresh-btn" 
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          {!isConnected && (
            <div className="view-only-notice">
              <div className="notice-icon">👀</div>
              <div className="notice-content">
                <h4>View Only Mode</h4>
                <p>Connect wallet to:</p>
                <ul>
                  <li>• Create portfolios with FHE</li>
                  <li>• Decrypt on-chain data</li>
                  <li>• Verify encrypted values</li>
                </ul>
              </div>
            </div>
          )}
          
          <div className="portfolio-list">
            {filteredPortfolios.length === 0 ? (
              <div className="no-portfolios">
                <p>No portfolios found</p>
                <button 
                  className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                  onClick={handleCreateClick}
                  title={!isConnected ? "Connect wallet" : !isInitialized ? "FHEVM initializing" : ""}
                >
                  {!isConnected ? "Connect Wallet" : "Create First Portfolio"}
                </button>
              </div>
            ) : filteredPortfolios.map((portfolio, index) => (
              <div 
                className={`portfolio-item ${selectedPortfolio?.id === portfolio.id ? "selected" : ""} ${portfolio.isVerified ? "verified" : ""}`} 
                key={index}
                onClick={() => {
                  setSelectedPortfolio(portfolio);
                  setDecryptedData(null);
                }}
              >
                <div className="portfolio-title">{portfolio.name}</div>
                <div className="portfolio-meta">
                  <span>Value: {portfolio.publicValue1}</span>
                  <span>Date: {new Date(portfolio.timestamp * 1000).toLocaleDateString()}</span>
                </div>
                <div className="portfolio-description">{portfolio.description}</div>
                <div className="portfolio-status">
                  Status: {portfolio.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                  {portfolio.isVerified && portfolio.decryptedValue && (
                    <span className="verified-amount">Decrypted: {portfolio.decryptedValue}</span>
                  )}
                </div>
                <div className="portfolio-creator">By: {portfolio.creator.substring(0, 6)}...{portfolio.creator.substring(38)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreatePortfolio 
          onSubmit={createPortfolio} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingPortfolio} 
          portfolioData={newPortfolioData} 
          setPortfolioData={setNewPortfolioData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {selectedPortfolio && (
        <PortfolioDetailModal 
          portfolio={selectedPortfolio} 
          onClose={() => { 
            setSelectedPortfolio(null); 
            setDecryptedData(null); 
          }} 
          decryptedData={decryptedData} 
          setDecryptedData={setDecryptedData} 
          isDecrypting={isDecrypting || fheIsDecrypting} 
          decryptData={() => handleDecryptClick(selectedPortfolio.id)}
          isConnected={isConnected}
          isFhevmInitialized={isInitialized && !fhevmInitializing}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const ModalCreatePortfolio: React.FC<{
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  portfolioData: any;
  setPortfolioData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, portfolioData, setPortfolioData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === 'value') {
      const intValue = value.replace(/[^\d]/g, '');
      setPortfolioData({ ...portfolioData, [name]: intValue });
    } else {
      setPortfolioData({ ...portfolioData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="create-portfolio-modal">
        <div className="modal-header">
          <h2>New Portfolio</h2>
          <button onClick={onClose} className="close-modal">×</button>
        </div>
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE 🔐 Encryption</strong>
            <p>Portfolio value encrypted with Zama FHE (Integer only)</p>
          </div>
          <div className="form-group">
            <label>Portfolio Name *</label>
            <input 
              type="text" 
              name="name" 
              value={portfolioData.name} 
              onChange={handleChange} 
              placeholder="Enter name..." 
            />
          </div>
          <div className="form-group">
            <label>Portfolio Value (Integer) *</label>
            <input 
              type="number" 
              name="value" 
              value={portfolioData.value} 
              onChange={handleChange} 
              placeholder="Enter value..." 
              step="1"
              min="0"
            />
            <div className="data-type-label">FHE Encrypted Integer</div>
          </div>
          <div className="form-group">
            <label>Description</label>
            <textarea 
              name="description" 
              value={portfolioData.description} 
              onChange={handleChange} 
              placeholder="Enter description..." 
            />
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !portfolioData.name || !portfolioData.value} 
            className="submit-btn"
          >
            {creating || isEncrypting ? "Encrypting..." : "Create Portfolio"}
          </button>
        </div>
      </div>
    </div>
  );
};

const PortfolioDetailModal: React.FC<{
  portfolio: PortfolioData;
  onClose: () => void;
  decryptedData: number | null;
  setDecryptedData: (value: number | null) => void;
  isDecrypting: boolean;
  decryptData: () => Promise<number | null>;
  isConnected: boolean;
  isFhevmInitialized: boolean;
}> = ({ portfolio, onClose, decryptedData, setDecryptedData, isDecrypting, decryptData, isConnected, isFhevmInitialized }) => {
  const handleDecrypt = async () => {
    if (!isConnected) return;
    if (!isFhevmInitialized) return;
    if (decryptedData !== null) { 
      setDecryptedData(null); 
      return; 
    }
    const decrypted = await decryptData();
    if (decrypted !== null) {
      setDecryptedData(decrypted);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="portfolio-detail-modal">
        <div className="modal-header">
          <h2>Portfolio Details</h2>
          <button onClick={onClose} className="close-modal">×</button>
        </div>
        <div className="modal-body">
          <div className="portfolio-info">
            <div className="info-item">
              <span>Name:</span>
              <strong>{portfolio.name}</strong>
            </div>
            <div className="info-item">
              <span>Creator:</span>
              <strong>{portfolio.creator.substring(0, 6)}...{portfolio.creator.substring(38)}</strong>
            </div>
            <div className="info-item">
              <span>Created:</span>
              <strong>{new Date(portfolio.timestamp * 1000).toLocaleDateString()}</strong>
            </div>
            <div className="info-item">
              <span>Public Value:</span>
              <strong>{portfolio.publicValue1}</strong>
            </div>
          </div>
          <div className="data-section">
            <h3>Encrypted Portfolio Data</h3>
            <div className="data-row">
              <div className="data-label">Portfolio Value:</div>
              <div className="data-value">
                {portfolio.isVerified && portfolio.decryptedValue ? 
                  `${portfolio.decryptedValue} (On-chain Verified)` : 
                  decryptedData !== null ? 
                  `${decryptedData} (Locally Decrypted)` : 
                  "🔒 FHE Encrypted Integer"
                }
              </div>
              {!isConnected ? (
                <button 
                  className="decrypt-btn disabled"
                  title="Connect wallet to decrypt"
                >
                  🔐 Connect to Decrypt
                </button>
              ) : !isFhevmInitialized ? (
                <button 
                  className="decrypt-btn disabled"
                  title="FHEVM initializing..."
                >
                  ⏳ Initializing...
                </button>
              ) : (
                <button 
                  className={`decrypt-btn ${(portfolio.isVerified || decryptedData !== null) ? 'decrypted' : ''}`}
                  onClick={handleDecrypt} 
                  disabled={isDecrypting}
                >
                  {isDecrypting ? (
                    "🔓 Verifying..."
                  ) : portfolio.isVerified ? (
                    "✅ Verified"
                  ) : decryptedData !== null ? (
                    "🔄 Re-verify"
                  ) : (
                    "🔓 Verify Decryption"
                  )}
                </button>
              )}
            </div>
            <div className="fhe-info">
              <div className="fhe-icon">🔐</div>
              <div>
                <strong>FHE 🔐 Self-Relaying Decryption</strong>
                <p>Click "Verify Decryption" to perform offline decryption and on-chain verification.</p>
                {!isConnected && (
                  <p className="fhe-warning">⚠️ Wallet connection required</p>
                )}
                {isConnected && !isFhevmInitialized && (
                  <p className="fhe-warning">⚠️ FHEVM initializing...</p>
                )}
              </div>
            </div>
          </div>
          <div className="portfolio-description-full">
            <h3>Description</h3>
            <p>{portfolio.description}</p>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
          {!portfolio.isVerified && isConnected && isFhevmInitialized && (
            <button 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
              className="verify-btn"
            >
              {isDecrypting ? "Verifying..." : "Verify on-chain"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;