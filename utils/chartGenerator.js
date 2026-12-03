const { createCanvas } = require('canvas');
const { Chart } = require('chart.js/auto');
const fs = require('fs');
const path = require('path');

const { Canvas } = require('canvas');

class ChartGenerator {
    constructor() {
        this.chartsDir = './charts';
        if (!fs.existsSync(this.chartsDir)) {
            fs.mkdirSync(this.chartsDir);
        }
    }

    async generateServerChart(statsData, date) {
        try {
            const canvas = createCanvas(800, 400);
            const ctx = canvas.getContext('2d');

            const labels = statsData.map(stat => {
                const d = new Date(stat.date);
                return `${d.getDate()}.${d.getMonth() + 1}`;
            });

            const joinedData = statsData.map(stat => stat.servers_joined || 0);
            const leftData = statsData.map(stat => stat.servers_left || 0);
            const netData = statsData.map(stat => (stat.servers_joined || 0) - (stat.servers_left || 0));

            new Chart(ctx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: [
                        {
                            label: 'Dołączone serwery',
                            data: joinedData,
                            borderColor: '#10B981',
                            backgroundColor: 'rgba(16, 185, 129, 0.1)',
                            tension: 0.4,
                            fill: true
                        },
                        {
                            label: 'Opuszczone serwery',
                            data: leftData,
                            borderColor: '#EF4444',
                            backgroundColor: 'rgba(239, 68, 68, 0.1)',
                            tension: 0.4,
                            fill: true
                        },
                        {
                            label: 'Netto',
                            data: netData,
                            borderColor: '#3B82F6',
                            backgroundColor: 'rgba(59, 130, 246, 0.1)',
                            tension: 0.4,
                            fill: true,
                            borderDash: [5, 5]
                        }
                    ]
                },
                options: {
                    responsive: false,
                    plugins: {
                        title: {
                            display: true,
                            text: `Statystyki serwerów - ${date}`,
                            font: { size: 16, weight: 'bold' },
                            color: '#1F2937'
                        },
                        legend: {
                            position: 'top',
                            labels: { font: { size: 12 } }
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            grid: { color: 'rgba(0,0,0,0.1)' },
                            ticks: { font: { size: 11 } }
                        },
                        x: {
                            grid: { color: 'rgba(0,0,0,0.1)' },
                            ticks: { font: { size: 11 } }
                        }
                    }
                }
            });

            const buffer = canvas.toBuffer('image/png');
            const filename = `servers-${date}.png`;
            const filepath = path.join(this.chartsDir, filename);
            
            fs.writeFileSync(filepath, buffer);
            return filepath;
            
        } catch (error) {
            console.error('❌ Błąd generowania wykresu serwerów:', error);
            return null;
        }
    }

    async generateActivityChart(statsData, date) {
        try {
            const canvas = createCanvas(800, 300);
            const ctx = canvas.getContext('2d');

            const labels = statsData.map(stat => {
                const d = new Date(stat.date);
                return `${d.getDate()}.${d.getMonth() + 1}`;
            });

            const commandsData = statsData.map(stat => stat.commands_used || 0);

            new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [{
                        label: 'Użyte komendy',
                        data: commandsData,
                        backgroundColor: '#8B5CF6',
                        borderColor: '#7C3AED',
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: false,
                    plugins: {
                        title: {
                            display: true,
                            text: `Aktywność komend - ${date}`,
                            font: { size: 16, weight: 'bold' },
                            color: '#1F2937'
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            grid: { color: 'rgba(0,0,0,0.1)' }
                        },
                        x: {
                            grid: { color: 'rgba(0,0,0,0.1)' }
                        }
                    }
                }
            });

            const buffer = canvas.toBuffer('image/png');
            const filename = `activity-${date}.png`;
            const filepath = path.join(this.chartsDir, filename);
            
            fs.writeFileSync(filepath, buffer);
            return filepath;
            
        } catch (error) {
            console.error('❌ Błąd generowania wykresu aktywności:', error);
            return null;
        }
    }

    async generatePieChart(statsData, date) {
        try {
            const canvas = createCanvas(600, 400);
            const ctx = canvas.getContext('2d');

            const totalJoined = statsData.reduce((sum, stat) => sum + (stat.servers_joined || 0), 0);
            const totalLeft = statsData.reduce((sum, stat) => sum + (stat.servers_left || 0), 0);
            const totalCommands = statsData.reduce((sum, stat) => sum + (stat.commands_used || 0), 0);

            const scaledCommands = Math.min(totalCommands / 10, 100);

            new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: ['Dołączone serwery', 'Opuszczone serwery', 'Aktywność komend'],
                    datasets: [{
                        data: [totalJoined, totalLeft, scaledCommands],
                        backgroundColor: ['#10B981', '#EF4444', '#8B5CF6'],
                        borderWidth: 2,
                        borderColor: '#FFFFFF'
                    }]
                },
                options: {
                    responsive: false,
                    plugins: {
                        title: {
                            display: true,
                            text: `Podsumowanie 7 dni - ${date}`,
                            font: { size: 16, weight: 'bold' }
                        },
                        legend: {
                            position: 'bottom'
                        },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    let label = context.label || '';
                                    if (label) {
                                        label += ': ';
                                    }
                                    if (context.dataIndex === 2) {
                                        label += `${totalCommands} komend`;
                                    } else {
                                        label += context.parsed;
                                    }
                                    return label;
                                }
                            }
                        }
                    }
                }
            });

            const buffer = canvas.toBuffer('image/png');
            const filename = `summary-${date}.png`;
            const filepath = path.join(this.chartsDir, filename);
            
            fs.writeFileSync(filepath, buffer);
            return filepath;
            
        } catch (error) {
            console.error('Błąd generowania wykresu kołowego:', error);
            return null;
        }
    }

    async generateAllCharts(statsData, date) {
        try {
            
            const serverChart = await this.generateServerChart(statsData, date);
            const activityChart = await this.generateActivityChart(statsData, date);
            const pieChart = await this.generatePieChart(statsData, date);

            const results = {
                serverChart,
                activityChart, 
                pieChart
            };

            const success = Object.values(results).every(chart => chart !== null);
            
            if (success) {
                return results;
            } else {
                return null;
            }
            
        } catch (error) {
            console.error('Błąd generowania wszystkich wykresów:', error);
            return null;
        }
    }

    cleanupOldCharts() {
        try {
            const files = fs.readdirSync(this.chartsDir);
            const now = Date.now();
            const weekAgo = now - (7 * 24 * 60 * 60 * 1000);

            let deletedCount = 0;
            files.forEach(file => {
                const filePath = path.join(this.chartsDir, file);
                const stats = fs.statSync(filePath);
                
                if (stats.mtimeMs < weekAgo) {
                    fs.unlinkSync(filePath);
                    deletedCount++;
                }
            });

            if (deletedCount > 0) {
            }
        } catch (error) {
            console.error('Błąd czyszczenia starych wykresów:', error);
        }
    }
}

module.exports = new ChartGenerator();
