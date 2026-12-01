import streamlit as st
import pandas as pd
import numpy as np
st.title("Object Orbiting Levels")

DATA_URL = ('https://planet4589.org/space/gcat/data/cat/satcat100k.html')

def load_data(nrows):
    data = pd.read_csv(DATA_URL, sep="\t", nrows=nrows, skiprows=2)
    return data

# Create a text element and let the reader know the data is loading.
data_load_state = st.text('Loading data...')
# Load 10,000 rows of data into the dataframe.
data = load_data(10000)
# Notify the reader that the data was successfully loaded.
data_load_state.text('Loading data...done!')

st.subheader('Raw Data')
st.write(data)


