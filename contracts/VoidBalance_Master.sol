pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract VoidBalanceMaster is ZamaEthereumConfig {
    
    struct PortfolioData {
        string portfolioId;             
        euint32 encryptedBalance;       
        uint256 publicAssetValue;       
        uint256 publicLiabilityValue;   
        string strategyDescription;     
        address creator;                
        uint256 timestamp;              
        uint32 decryptedBalance;        
        bool isRebalanced;              
    }
    
    mapping(string => PortfolioData) public portfolioData;
    string[] public portfolioIds;
    
    event PortfolioCreated(string indexed portfolioId, address indexed creator);
    event RebalanceVerified(string indexed portfolioId, uint32 decryptedBalance);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createPortfolio(
        string calldata portfolioId,
        string calldata strategyDescription,
        externalEuint32 encryptedBalance,
        bytes calldata inputProof,
        uint256 publicAssetValue,
        uint256 publicLiabilityValue
    ) external {
        require(bytes(portfolioData[portfolioId].portfolioId).length == 0, "Portfolio already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedBalance, inputProof)), "Invalid encrypted input");
        
        portfolioData[portfolioId] = PortfolioData({
            portfolioId: portfolioId,
            encryptedBalance: FHE.fromExternal(encryptedBalance, inputProof),
            publicAssetValue: publicAssetValue,
            publicLiabilityValue: publicLiabilityValue,
            strategyDescription: strategyDescription,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedBalance: 0,
            isRebalanced: false
        });
        
        FHE.allowThis(portfolioData[portfolioId].encryptedBalance);
        FHE.makePubliclyDecryptable(portfolioData[portfolioId].encryptedBalance);
        
        portfolioIds.push(portfolioId);
        emit PortfolioCreated(portfolioId, msg.sender);
    }
    
    function verifyRebalance(
        string calldata portfolioId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(portfolioData[portfolioId].portfolioId).length > 0, "Portfolio does not exist");
        require(!portfolioData[portfolioId].isRebalanced, "Portfolio already rebalanced");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(portfolioData[portfolioId].encryptedBalance);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        portfolioData[portfolioId].decryptedBalance = decodedValue;
        portfolioData[portfolioId].isRebalanced = true;
        
        emit RebalanceVerified(portfolioId, decodedValue);
    }
    
    function getEncryptedBalance(string calldata portfolioId) external view returns (euint32) {
        require(bytes(portfolioData[portfolioId].portfolioId).length > 0, "Portfolio does not exist");
        return portfolioData[portfolioId].encryptedBalance;
    }
    
    function getPortfolioData(string calldata portfolioId) external view returns (
        string memory strategyDescription,
        uint256 publicAssetValue,
        uint256 publicLiabilityValue,
        address creator,
        uint256 timestamp,
        bool isRebalanced,
        uint32 decryptedBalance
    ) {
        require(bytes(portfolioData[portfolioId].portfolioId).length > 0, "Portfolio does not exist");
        PortfolioData storage data = portfolioData[portfolioId];
        
        return (
            data.strategyDescription,
            data.publicAssetValue,
            data.publicLiabilityValue,
            data.creator,
            data.timestamp,
            data.isRebalanced,
            data.decryptedBalance
        );
    }
    
    function getAllPortfolioIds() external view returns (string[] memory) {
        return portfolioIds;
    }
    
    function isOperational() public pure returns (bool) {
        return true;
    }
}